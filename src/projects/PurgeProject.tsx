import { compareCodes, showCode } from "../domain/codes";
import { useMemo, useState } from "react";
import {
  subtreeIds,
  toExperiment,
  toProject,
  type Project,
} from "../domain/projects";
import { taskRow, toTask } from "../domain/tasks";
import { eventRow, toEvent } from "../domain/calendar";
import { attachmentRow, toAttachment } from "../domain/attachments";
import { noteRow, toNote } from "../domain/notes";
import { useAction } from "../lib/useAction";
import { useRecords, useStorage } from "../storage/StorageProvider";

// Deleting a project retires it: the row stays, so other devices learn of it
// and its number is never handed out twice. Purging takes it away for good,
// which frees the number again. That is not something to do by accident, so
// it lives here, names everything that will go, and asks for the project's
// code to be typed out.
//
// Everything filed under the project goes with it: its sub-projects, every
// experiment in them, and the to-dos, calendar entries and attachments of
// those experiments. Two things stay. Notes are your own writing, so they are
// kept and simply no longer filed under the project. Runs are the lab book:
// they are never deleted, keep their own frozen copy of the protocol and
// everything logged, and no longer point at an experiment.

export function PurgeProject() {
  const { storage } = useStorage();
  const { busy, error, run } = useAction();
  const projects = useRecords("projects", { includeDeleted: true }).map((r) =>
    toProject(r.data),
  );
  const experiments = useRecords("experiments", { includeDeleted: true }).map(
    (r) => toExperiment(r.data),
  );
  const runs = useRecords("runs", { includeDeleted: true });
  const tasks = useRecords("tasks").map((r) => toTask(r.data));
  const events = useRecords("calendar_events").map((r) => toEvent(r.data));
  const attachments = useRecords("attachments").map((r) =>
    toAttachment(r.data),
  );
  const notes = useRecords("notes").map((r) => toNote(r.data));
  const [id, setId] = useState("");
  const [typed, setTyped] = useState("");
  const [done, setDone] = useState("");

  const chosen = projects.find((p) => p.id === id);
  const plan = useMemo(() => {
    if (!chosen) return null;
    const ids = [...subtreeIds(projects, chosen.id)];
    const exps = experiments.filter((e) => ids.includes(e.project_id));
    const refs = new Set(exps.map((e) => e.id));
    const inProject = (x: {
      project_id?: string | null;
      experiment_ref?: string | null;
    }) =>
      (!!x.project_id && ids.includes(x.project_id)) ||
      (!!x.experiment_ref && refs.has(x.experiment_ref));
    const attached = runs.filter((r) =>
      refs.has(
        String((r.data as { experiment_ref?: string }).experiment_ref ?? ""),
      ),
    );
    return {
      ids,
      children: ids.length - 1,
      exps,
      attached,
      tasks: tasks.filter(inProject),
      events: events.filter(
        (e) => !!e.experiment_ref && refs.has(e.experiment_ref),
      ),
      attachments: attachments.filter(inProject),
      notes: notes.filter(inProject),
      signed: exps.filter((e) => !!e.signed_at && !e.deleted_at),
    };
  }, [chosen, projects, experiments, runs, tasks, events, attachments, notes]);

  const purge = () =>
    run(async () => {
      if (!chosen || !plan) return;
      const now = new Date().toISOString();
      // What hangs off the experiments is retired first, so a purge that stops
      // half-way never leaves a to-do pointing at an experiment that is gone.
      for (const t of plan.tasks)
        await storage.save("tasks", taskRow({ ...t, deleted_at: now }));
      for (const e of plan.events)
        await storage.save(
          "calendar_events",
          eventRow({ ...e, deleted_at: now }),
        );
      for (const a of plan.attachments)
        await storage.save(
          "attachments",
          attachmentRow({ ...a, deleted_at: now }),
        );
      for (const n of plan.notes)
        await storage.save(
          "notes",
          noteRow({ ...n, project_id: null, experiment_ref: null }),
        );
      for (const e of plan.exps) await storage.purge("experiments", [e.id]);
      // Children before parents, so a half-finished purge never orphans one.
      await storage.purge("projects", [...plan.ids].reverse());
      setDone(
        `${showCode(chosen.code)} ${chosen.name} is gone, along with everything under it. The number ${showCode(chosen.code)} is no longer taken.`,
      );
      setId("");
      setTyped("");
    });

  return (
    <section className="section" aria-labelledby="s-purge">
      <h2 className="h2" id="s-purge">
        Purge a project
      </h2>
      <p className="hint">
        Deleting a project keeps its row, so the number stays taken and the
        other devices learn of the deletion. Purging removes it, every
        sub-project and every experiment in it from the server, the folder and
        this device as though it had never existed, which gives its number back:
        the next project you create takes the highest number still in use, plus
        one. There is no undo, so export anything you want to keep first.
      </p>
      {done && (
        <p className="notice" role="status">
          {done}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="field">
        <label htmlFor="purge-project">Project</label>
        <select
          id="purge-project"
          className="input"
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            setTyped("");
            setDone("");
          }}
        >
          <option value="">Choose a project…</option>
          {[...projects]
            .sort((a, b) => compareCodes(a.code, b.code))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {showCode(p.code)} · {p.name}
                {p.deleted_at ? " (deleted)" : ""}
              </option>
            ))}
        </select>
      </div>

      {chosen && plan && (
        <Confirm
          chosen={chosen}
          plan={plan}
          typed={typed}
          setTyped={setTyped}
          busy={busy}
          onPurge={purge}
        />
      )}
    </section>
  );
}

function Confirm({
  chosen,
  plan,
  typed,
  setTyped,
  busy,
  onPurge,
}: {
  chosen: Project;
  plan: {
    children: number;
    exps: unknown[];
    attached: unknown[];
    tasks: unknown[];
    events: unknown[];
    attachments: unknown[];
    notes: unknown[];
    signed: { code: string }[];
  };
  typed: string;
  setTyped: (s: string) => void;
  busy: boolean;
  onPurge: () => void;
}) {
  const n = (k: number, one: string, many = `${one}s`) =>
    `${k} ${k === 1 ? one : many}`;
  const also = [
    plan.tasks.length && n(plan.tasks.length, "to-do"),
    plan.events.length &&
      n(plan.events.length, "calendar entry", "calendar entries"),
    plan.attachments.length && n(plan.attachments.length, "attachment"),
  ].filter(Boolean);
  return (
    <>
      <dl className="kv">
        <dt>Will be removed</dt>
        <dd>
          {showCode(chosen.code)} {chosen.name}
          {plan.children > 0 && `, ${n(plan.children, "sub-project")}`}
          {plan.exps.length > 0 &&
            `, ${n(plan.exps.length, "experiment")} (all of them, in every sub-project)`}
        </dd>
        {also.length > 0 && (
          <>
            <dt>Also removed</dt>
            <dd>{also.join(", ")}</dd>
          </>
        )}
        {plan.notes.length > 0 && (
          <>
            <dt>Kept</dt>
            <dd>
              {n(plan.notes.length, "note")}, no longer filed under the project
            </dd>
          </>
        )}
        {plan.attached.length > 0 && (
          <>
            <dt>Stays in the lab book</dt>
            <dd>
              {n(plan.attached.length, "run")}. A run is the record of what you
              did, so it is never deleted; it keeps its copy of the protocol and
              everything logged, and no longer points at an experiment.
            </dd>
          </>
        )}
      </dl>
      {plan.signed.length > 0 ? (
        <p className="notice" role="status">
          {plan.signed.map((e) => showCode(e.code)).join(", ")}{" "}
          {plan.signed.length === 1 ? "is" : "are"} signed. A signed experiment
          is part of the record and cannot be purged, so neither can this
          project.
        </p>
      ) : (
        <>
          <div className="field">
            <label htmlFor="purge-confirm">
              Type <strong>{showCode(chosen.code)}</strong> to confirm
            </label>
            <input
              id="purge-confirm"
              className="input"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={showCode(chosen.code)}
            />
          </div>
          <div className="actions">
            <button
              className="btn danger"
              disabled={busy || typed.trim() !== showCode(chosen.code)}
              onClick={onPurge}
            >
              Purge {showCode(chosen.code)} for good
            </button>
          </div>
        </>
      )}
    </>
  );
}
