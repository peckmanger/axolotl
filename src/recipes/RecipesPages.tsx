import { LabShare, useLabMark } from '../lab/LabShare'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  RECIPE_KINDS,
  VOLUME_UNITS,
  allTags,
  calculatorInputs,
  componentReagents,
  newComponent,
  newRecipe,
  recipeRow,
  scaleRecipe,
  searchRecipes,
  type Recipe,
  type RecipeComponent,
  type RecipeKind,
  type VolumeUnit,
} from '../domain/recipes'
import { plainCalcUrl } from '../calc/link'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { RichText } from '../notes/RichText'
import { Suggest } from '../reagents/Suggest'
import { useReagents } from '../reagents/useReagents'
import { searchReagents } from '../domain/reagents'
import { SidePanel } from '../shell/SidePanel'
import { useOpenTab } from '../shell/tabs'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { DELETE_RECIPE, deleteRecipe, useRecipes } from './useRecipes'

// The recipe book (V2.26.0). The list is what you keep; a recipe's own page
// is the thing you read at the bench, with the batch size at the top, so the
// numbers on screen are the numbers you are actually pipetting.

const kindLabel = (k: RecipeKind) => RECIPE_KINDS.find((x) => x.id === k)?.label ?? k
type Sort = 'name' | 'kind' | 'recent'

// ------------------------------------------------------------------ list

export function RecipesPage() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('recipes')
  const recipes = useRecipes()
  const mark = useLabMark('recipes')
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<'all' | RecipeKind>('all')
  const [tag, setTag] = useState<'all' | string>('all')
  const [sort, setSort] = useState<Sort>('name')
  const tags = useMemo(() => allTags(recipes), [recipes])

  const shown = useMemo(() => {
    let list = searchRecipes(q, recipes)
    if (kind !== 'all') list = list.filter((r) => r.kind === kind)
    if (tag !== 'all') list = list.filter((r) => r.tags.includes(tag))
    if (sort === 'kind') list = list.slice().sort((a, b) => kindLabel(a.kind).localeCompare(kindLabel(b.kind)) || a.name.localeCompare(b.name))
    return list
  }, [recipes, q, kind, tag, sort])

  const create = () =>
    run(async () => {
      const r = newRecipe('New recipe')
      await storage.save('recipes', recipeRow(r))
      navigate(`/recipes/${r.id}?edit=1`)
    })

  return (
    <>
      <PageHead
        crumb="Lab"
        title="Recipes"
        actions={
          canWrite && (
            <button className="btn primary" disabled={busy} onClick={() => void create()}>
              New recipe
            </button>
          )
        }
      />
      <div className="page wide">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!canWrite && <p className="hint">{reason}</p>}
        {recipes.length > 0 && (
          <div className="filterbar">
            <input className="input grow" type="search" aria-label="Search recipes" placeholder="Search name, tag, component" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="input" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as 'all' | RecipeKind)}>
              <option value="all">Any kind</option>
              {RECIPE_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
            {tags.length > 0 && (
              <select className="input" aria-label="Tag" value={tag} onChange={(e) => setTag(e.target.value)}>
                <option value="all">Any tag</option>
                {tags.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}
            <select className="input" aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="name">Sort: Name</option>
              <option value="kind">Sort: Kind</option>
            </select>
          </div>
        )}
        {shown.length === 0 ? (
          <Empty title={recipes.length ? 'Nothing matches' : 'No recipes yet'}>
            {recipes.length
              ? 'Try another search.'
              : 'Write down the media and buffers you make: the components, what volume it is written for, and how long it keeps. A recipe then scales to any batch, fills the Medium / buffer calculator, and tells Prep-ahead what has to be made before next week.'}
          </Empty>
        ) : (
          <section className="section" aria-label="Recipes">
            {shown.map((r) => (
              <Link className="row link" key={r.id} to={`/recipes/${r.id}`}>
                <span className="grow">
                  <span className="strong">{r.name || 'Unnamed recipe'}</span>
                  {mark(r.id)}
                  <small className="muted block">
                    {[kindLabel(r.kind), `${r.volume} ${r.volume_unit}`, `${r.components.length} ${r.components.length === 1 ? 'component' : 'components'}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                {r.tags.slice(0, 3).map((t) => (
                  <span className="tag idle" key={t}>
                    {t}
                  </span>
                ))}
                {r.shelf_life_days !== null && <span className="muted nowrap num">keeps {r.shelf_life_days} d</span>}
              </Link>
            ))}
          </section>
        )}
      </div>
    </>
  )
}

// ------------------------------------------------------------------ one recipe

export function RecipePage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('recipes')
  const recipes = useRecipes()
  const { reagents } = useReagents()
  const { busy, error, run } = useAction()
  const openTab = useOpenTab()
  const navigate = useNavigate()
  const recipe = recipes.find((r) => r.id === id)
  const [editing, setEditing] = useState(() => new URLSearchParams(window.location.search).get('edit') === '1')
  // Null until you touch it: then it is exactly what you typed, empty
  // included, so the box can be cleared and retyped.
  const [batch, setBatch] = useState<string | null>(null)
  const [unit, setUnit] = useState<VolumeUnit | null>(null)

  if (!recipe)
    return (
      <>
        <PageHead crumb="Recipes" title="Recipe" />
        <div className="page">
          <Empty title="Not here">
            This recipe is not on this device. <Link to="/recipes">Back to the recipe book</Link>.
          </Empty>
        </div>
      </>
    )

  const typed = batch === null ? recipe.volume : Number(batch)
  const volume = Number.isFinite(typed) && typed > 0 ? typed : recipe.volume
  const batchUnit = unit ?? recipe.volume_unit
  const scaled = scaleRecipe(recipe, volume, batchUnit)
  const links = componentReagents(recipe, reagents)
  const scaledAway = Math.abs(scaled.factor - 1) > 1e-9

  const save = (next: Recipe) =>
    run(async () => {
      await storage.save('recipes', recipeRow(next))
      setEditing(false)
    })
  const retire = () =>
    run(async () => {
      await storage.save('recipes', recipeRow({ ...recipe, deleted_at: new Date().toISOString() }))
      navigate('/recipes')
    })
  const destroy = () => {
    if (!confirm(DELETE_RECIPE(recipe.name))) return
    void run(async () => {
      await deleteRecipe(storage, recipe.id)
      navigate('/recipes')
    })
  }

  return (
    <>
      <PageHead
        crumb="Recipes"
        title={recipe.name || 'Unnamed recipe'}
        actions={
          canWrite && (
            <>
              <button className="btn" onClick={() => setEditing(true)}>
                Edit
              </button>
              <button className="btn" disabled={busy} onClick={() => void retire()}>
                Archive
              </button>
              {/* The phone archives; only the computer deletes for good. */}
              {storage.role !== 'viewer' && (
                <button className="btn" disabled={busy} onClick={destroy}>
                  Delete
                </button>
              )}
            </>
          )
        }
      />
      <div className="page wide">
        <LabShare kind="recipes" id={recipe.id} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="muted">
          {[kindLabel(recipe.kind), recipe.ph ? `pH ${recipe.ph}` : null, recipe.sterilise, recipe.storage, recipe.shelf_life_days !== null ? `keeps ${recipe.shelf_life_days} days` : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {recipe.tags.length > 0 && (
          <p className="actions tight">
            {recipe.tags.map((t) => (
              <span className="tag idle" key={t}>
                {t}
              </span>
            ))}
          </p>
        )}

        <section className="section">
          <div className="filters">
            <label className="field inline">
              <span>Make</span>
              <input
                className="input sm num"
                type="number"
                min={0}
                step="any"
                aria-label="Batch volume"
                value={batch ?? String(recipe.volume)}
                onChange={(e) => setBatch(e.target.value)}
              />
            </label>
            <label className="field inline">
              <span className="keepcase">Unit</span>
              <select className="input sm" aria-label="Batch unit" value={batchUnit} onChange={(e) => setUnit(e.target.value as VolumeUnit)}>
                {VOLUME_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
            {scaledAway && (
              <button className="linkbtn" onClick={() => { setBatch(null); setUnit(null) }}>
                Back to {recipe.volume} {recipe.volume_unit}
              </button>
            )}
            <span className="grow" />
            <button
              className="btn sm"
              onClick={() => openTab(plainCalcUrl('medium', calculatorInputs(recipe, volume, batchUnit)), 'Medium / buffer')}
            >
              Open in the calculator
            </button>
          </div>
          {scaled.problem && (
            <p className="notice" role="alert">
              {scaled.problem}
            </p>
          )}
          {recipe.components.length === 0 ? (
            <Empty title="No components yet">Add what goes in, each either diluted from a stock or weighed out.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="tbl rows">
                <thead>
                  <tr>
                    <th>Component</th>
                    <th>As written</th>
                    <th className="num">
                      For {volume} <span className="keepcase">{batchUnit}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {scaled.components.map((c) => {
                    const reagent = links.get(c.component.id)
                    return (
                      <tr key={c.component.id}>
                        <td>
                          <span className="strong">{c.component.name || 'Unnamed'}</span>
                          {reagent && (
                            <small className="muted block">
                              <Link to={`/reagents/${reagent.id}`}>{reagent.name}</Link>
                              {reagent.catalogue_no ? ` · ${reagent.catalogue_no}` : ''}
                            </small>
                          )}
                          {c.component.note && <small className="muted block">{c.component.note}</small>}
                        </td>
                        <td className="muted">{c.detail}</td>
                        <td className="num strong">{c.amount}</td>
                      </tr>
                    )
                  })}
                  {scaled.makeUp && (
                    <tr>
                      <td className="strong">Make up to volume</td>
                      <td className="muted">{recipe.diluent ?? 'Water'}</td>
                      <td className="num strong">{scaled.makeUp}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {recipe.steps && (
          <section className="section">
            <h2 className="h2">Method</h2>
            <RichText text={recipe.steps} />
          </section>
        )}
        {(recipe.notes || recipe.source) && (
          <section className="section">
            {recipe.notes && <p>{recipe.notes}</p>}
            {recipe.source && <p className="hint">Source: {recipe.source}</p>}
          </section>
        )}
      </div>
      {editing && (
        <SidePanel title="Recipe" onClose={() => setEditing(false)}>
          <RecipeForm recipe={recipe} busy={busy} canWrite={canWrite} onSave={save} reagentNames={reagents} />
        </SidePanel>
      )}
    </>
  )
}

// ------------------------------------------------------------------ the form

function RecipeForm({
  recipe,
  busy,
  canWrite,
  onSave,
  reagentNames,
}: {
  recipe: Recipe
  busy: boolean
  canWrite: boolean
  onSave: (r: Recipe) => void
  reagentNames: ReturnType<typeof useReagents>['reagents']
}) {
  const [draft, setDraft] = useState(recipe)
  const [tagText, setTagText] = useState(recipe.tags.join(', '))
  const set = (patch: Partial<Recipe>) => setDraft((d) => ({ ...d, ...patch }))
  const setComponent = (id: string, patch: Partial<RecipeComponent>) =>
    set({ components: draft.components.map((c) => (c.id === id ? { ...c, ...patch } : c)) })

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({
          ...draft,
          name: draft.name.trim(),
          tags: tagText.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 20),
          components: draft.components.filter((c) => c.name.trim() || c.stock !== null || c.amount !== null),
        })
      }}
    >
      <div className="field">
        <label htmlFor="rec-name">Name</label>
        <input id="rec-name" className="input" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Complete medium" required />
      </div>
      <div className="grid-two">
        <div className="field">
          <label htmlFor="rec-kind">Kind</label>
          <select id="rec-kind" className="input sm" value={draft.kind} onChange={(e) => set({ kind: e.target.value as RecipeKind })}>
            {RECIPE_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rec-tags">Tags</label>
          <input id="rec-tags" className="input sm" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="culture, falciparum" />
        </div>
      </div>
      <div className="grid-two">
        <div className="field">
          <label htmlFor="rec-vol">Written for</label>
          <input id="rec-vol" className="input sm num" type="number" min={0} step="any" value={draft.volume} onChange={(e) => set({ volume: Number(e.target.value) || 0 })} />
        </div>
        <div className="field">
          <label htmlFor="rec-unit" className="keepcase">
            Unit
          </label>
          <select id="rec-unit" className="input sm" value={draft.volume_unit} onChange={(e) => set({ volume_unit: e.target.value as VolumeUnit })}>
            {VOLUME_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
      </div>

      <section className="stack">
        <h3 className="h3">Components</h3>
        {draft.components.map((c, i) => (
          <div className="card" key={c.id}>
            <div className="field">
              <label htmlFor={`rec-c-${c.id}`}>Component {i + 1}</label>
              <Suggest
                id={`rec-c-${c.id}`}
                value={c.name}
                placeholder="Hypoxanthine"
                className="input sm"
                onText={(name) => setComponent(c.id, { name, reagentId: null })}
                options={c.name.trim() ? searchReagents(c.name, reagentNames, 6) : []}
                keyOf={(r) => r.id}
                render={(r) => ({ title: r.name, detail: [r.supplier, r.catalogue_no].filter(Boolean).join(' · ') })}
                onPick={(r) => setComponent(c.id, { name: r.name, reagentId: r.id })}
              />
              {c.reagentId && <p className="hint">Linked to the reagent on your shelf, so its lot and expiry are known.</p>}
            </div>
            <div className="grid-two">
              <div className="field">
                <label htmlFor={`rec-s-${c.id}`}>Stock</label>
                <input
                  id={`rec-s-${c.id}`}
                  className="input sm num"
                  type="number"
                  step="any"
                  value={c.stock ?? ''}
                  onChange={(e) => setComponent(c.id, { stock: e.target.value === '' ? null : Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor={`rec-f-${c.id}`}>Final</label>
                <input
                  id={`rec-f-${c.id}`}
                  className="input sm num"
                  type="number"
                  step="any"
                  value={c.final ?? ''}
                  onChange={(e) => setComponent(c.id, { final: e.target.value === '' ? null : Number(e.target.value) })}
                />
              </div>
            </div>
            <div className="grid-two">
              <div className="field">
                <label htmlFor={`rec-u-${c.id}`} className="keepcase">
                  Unit of both
                </label>
                <input id={`rec-u-${c.id}`} className="input sm" value={c.unit ?? ''} placeholder="mM" onChange={(e) => setComponent(c.id, { unit: e.target.value || null })} />
              </div>
              <div className="field">
                <label htmlFor={`rec-a-${c.id}`}>Or weigh in</label>
                <div className="with-unit">
                  <input
                    id={`rec-a-${c.id}`}
                    className="input sm num"
                    type="number"
                    step="any"
                    value={c.amount ?? ''}
                    onChange={(e) => setComponent(c.id, { amount: e.target.value === '' ? null : Number(e.target.value) })}
                  />
                  <input
                    className="input sm unit"
                    aria-label={`Unit of component ${i + 1}`}
                    value={c.amountUnit ?? ''}
                    placeholder="g"
                    onChange={(e) => setComponent(c.id, { amountUnit: e.target.value || null })}
                  />
                </div>
              </div>
            </div>
            <div className="actions tight">
              <button className="linkbtn" type="button" onClick={() => set({ components: draft.components.filter((x) => x.id !== c.id) })}>
                Remove
              </button>
            </div>
          </div>
        ))}
        <button className="btn sm" type="button" onClick={() => set({ components: [...draft.components, newComponent()] })}>
          Add component
        </button>
        <p className="hint">
          A component is either diluted from a stock (stock and final strength in the same unit) or weighed in (an amount for the volume above). Both scale
          with the batch.
        </p>
      </section>

      <div className="grid-two">
        <div className="field">
          <label htmlFor="rec-diluent">Made up with</label>
          <input id="rec-diluent" className="input sm" value={draft.diluent ?? ''} placeholder="Water" onChange={(e) => set({ diluent: e.target.value || null })} />
        </div>
        <div className="field">
          <label htmlFor="rec-ph">pH</label>
          <input id="rec-ph" className="input sm" value={draft.ph ?? ''} placeholder="7.4" onChange={(e) => set({ ph: e.target.value || null })} />
        </div>
      </div>
      <div className="grid-two">
        <div className="field">
          <label htmlFor="rec-ster">Sterilised</label>
          <input id="rec-ster" className="input sm" value={draft.sterilise ?? ''} placeholder="0.22 µm filter" onChange={(e) => set({ sterilise: e.target.value || null })} />
        </div>
        <div className="field">
          <label htmlFor="rec-store">Stored</label>
          <input id="rec-store" className="input sm" value={draft.storage ?? ''} placeholder="4 °C" onChange={(e) => set({ storage: e.target.value || null })} />
        </div>
      </div>
      <div className="grid-two">
        <div className="field">
          <label htmlFor="rec-shelf">Keeps for</label>
          <div className="with-unit">
            <input
              id="rec-shelf"
              className="input sm num"
              type="number"
              min={0}
              value={draft.shelf_life_days ?? ''}
              onChange={(e) => set({ shelf_life_days: e.target.value === '' ? null : Math.round(Number(e.target.value)) })}
            />
            <span className="unit-label keepcase">days</span>
          </div>
          <p className="hint">Prep-ahead will not have you make it earlier than this.</p>
        </div>
        <div className="field">
          <label htmlFor="rec-prep">Takes about</label>
          <div className="with-unit">
            <input
              id="rec-prep"
              className="input sm num"
              type="number"
              min={0}
              value={draft.prep_minutes ?? ''}
              onChange={(e) => set({ prep_minutes: e.target.value === '' ? null : Math.round(Number(e.target.value)) })}
            />
            <span className="unit-label keepcase">min</span>
          </div>
        </div>
      </div>
      <div className="field">
        <label htmlFor="rec-steps">Method</label>
        <textarea id="rec-steps" className="input" rows={6} value={draft.steps ?? ''} onChange={(e) => set({ steps: e.target.value || null })} />
        <p className="hint">The same writing as a note: **bold**, - lists, ## headings.</p>
      </div>
      <div className="grid-two">
        <div className="field">
          <label htmlFor="rec-source">Source</label>
          <input id="rec-source" className="input sm" value={draft.source ?? ''} onChange={(e) => set({ source: e.target.value || null })} />
        </div>
        <div className="field">
          <label htmlFor="rec-notes">Notes</label>
          <input id="rec-notes" className="input sm" value={draft.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} />
        </div>
      </div>
      <div className="actions">
        <button className="btn primary" type="submit" disabled={!canWrite || !draft.name.trim() || busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  )
}
