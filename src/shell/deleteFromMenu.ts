import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { showCode } from '../domain/codes'
import { noteRow, noteTitle } from '../domain/notes'
import { experimentRow, projectRow } from '../domain/projects'
import { archiveTemplate, versionRow } from '../domain/protocols'
import { recipeRow } from '../domain/recipes'
import { useNotes } from '../notes/NotesPages'
import { useExperiments, useProjects, useTemplates } from '../projects/ProjectsPages'
import { DELETE_RECIPE, deleteRecipe, useRecipes } from '../recipes/useRecipes'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import type { MenuItem } from './ContextMenu'

// "Delete" in the right-click menu, for anything that has its own address:
// a note, an experiment, an empty project, and a protocol (which goes to the
// archive, as its own page does: runs still point at it), and a recipe, which
// can go either way (V2.30.1). Each asks first,
// exactly as the button on the thing's own page would, and does the same.

export type Deletable = { kind: 'note' | 'experiment' | 'project' | 'protocol' | 'recipe'; id: string }

/** What a path inside the app can be deleted as, if anything. */
export function deletableOf(path: string): Deletable | null {
  const m = /^\/(projects|experiments|protocols|notes|recipes)\/([^/?#]+)\/?(?:[?#].*)?$/.exec(path)
  if (!m || m[2] === 'new') return null
  const kind = ({ projects: 'project', experiments: 'experiment', protocols: 'protocol', notes: 'note', recipes: 'recipe' } as const)[m[1] as 'projects']
  return { kind, id: decodeURIComponent(m[2]) }
}

const LIST: Record<Deletable['kind'], string> = { note: '/notes', experiment: '/experiments', project: '/projects', protocol: '/protocols', recipe: '/recipes' }

/** The menu item for a path, or null when there is nothing to delete there or this device may not. */
export function useDeleteItem(): (path: string) => MenuItem | MenuItem[] | null {
  const { storage } = useStorage()
  const navigate = useNavigate()
  const notes = useNotes()
  const projects = useProjects().live
  const experiments = useExperiments().live
  const templates = useTemplates()
  const recipes = useRecipes()
  const canNotes = useCanWrite('notes').canWrite
  const canExperiments = useCanWrite('experiments').canWrite
  const canProjects = useCanWrite('projects').canWrite
  const canProtocols = useCanWrite('protocol_versions').canWrite
  const canRecipes = useCanWrite('recipes').canWrite

  return useCallback(
    (path: string): MenuItem | MenuItem[] | null => {
      const d = deletableOf(path)
      if (!d) return null
      const now = () => new Date().toISOString()
      // Leave the page of something that no longer exists.
      const away = () => {
        if (window.location.pathname.includes(`${LIST[d.kind]}/${d.id}`)) navigate(LIST[d.kind])
      }
      const item = (label: string, ask: string, act: () => Promise<unknown>): MenuItem => ({
        label,
        danger: true,
        run: () => {
          if (!confirm(ask)) return
          void act()
            .then(away)
            .catch((e: unknown) => alert(e instanceof Error ? e.message : String(e)))
        },
      })
      switch (d.kind) {
        case 'note': {
          const n = notes.find((n) => n.id === d.id && !n.deleted_at)
          if (!n || !canNotes) return null
          return item('Delete note', `Delete the note “${noteTitle(n)}”? It can be brought back from the folder.`, () => storage.save('notes', noteRow({ ...n, deleted_at: now() })))
        }
        case 'experiment': {
          const x = experiments.find((x) => x.id === d.id)
          if (!x || !canExperiments) return null
          if (x.signed_at) return { label: 'Signed: cannot be deleted', danger: true, disabled: true, run: () => undefined }
          return item('Delete experiment', `Delete experiment ${showCode(x.code)} “${x.name}”? Its code is not reused.`, () =>
            storage.save('experiments', experimentRow({ ...x, deleted_at: now() })),
          )
        }
        case 'project': {
          const p = projects.find((p) => p.id === d.id)
          if (!p || !canProjects) return null
          const busy = experiments.some((x) => x.project_id === p.id) || projects.some((c) => c.parent_id === p.id)
          if (busy) return { label: 'Delete project (empty it first)', danger: true, disabled: true, run: () => undefined }
          return item('Delete project', `Delete project ${showCode(p.code)} “${p.name}”?`, () => storage.save('projects', projectRow({ ...p, deleted_at: now() })))
        }
        case 'recipe': {
          const r = recipes.find((r) => r.id === d.id)
          if (!r || !canRecipes) return null
          const archive: MenuItem = {
            label: 'Archive recipe',
            run: () =>
              void storage
                .save('recipes', recipeRow({ ...r, deleted_at: now() }))
                .then(away)
                .catch((e: unknown) => alert(e instanceof Error ? e.message : String(e))),
          }
          // The phone archives; only the computer deletes for good.
          if (storage.role === 'viewer') return archive
          return [archive, item('Delete recipe for good', DELETE_RECIPE(r.name), () => deleteRecipe(storage, r.id))]
        }
        case 'protocol': {
          const t = templates.find((t) => t.templateId === d.id && !t.archived)
          if (!t || !canProtocols) return null
          return item(
            'Move protocol to the archive',
            `Move “${t.latest.name}” to the archive? It leaves the library and the protocol pickers, and waits in Settings → Archive until you restore it or delete it for good. Experiments and runs that use it are not affected.`,
            async () => {
              for (const v of archiveTemplate(t, now())) await storage.save('protocol_versions', versionRow(v))
            },
          )
        }
      }
    },
    [storage, navigate, notes, projects, experiments, templates, recipes, canNotes, canExperiments, canProjects, canProtocols, canRecipes],
  )
}
