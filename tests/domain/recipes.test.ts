import {
  allTags,
  calculatorInputs,
  newComponent,
  newRecipe,
  recipeFor,
  recipeLine,
  scaleRecipe,
  searchRecipes,
  toRecipe,
  volumeText,
  type Recipe,
} from '../../src/domain/recipes'

// The recipe book (V2.26.0): a recipe scales, feeds the Medium / buffer
// calculator, and is found by name, tag or component.

const medium = (): Recipe =>
  newRecipe('Complete medium', {
    volume: 500,
    volume_unit: 'mL',
    diluent: 'RPMI',
    tags: ['culture', 'falciparum'],
    shelf_life_days: 14,
    components: [
      newComponent({ name: 'Albumax', stock: 10, final: 0.5, unit: '%' }),
      newComponent({ name: 'Hypoxanthine', stock: 50, final: 0.2, unit: 'mM' }),
      newComponent({ name: 'NaHCO₃', amount: 2.1, amountUnit: 'g' }),
    ],
  })

describe('scaling a recipe', () => {
  it('dilutes each stock by final ÷ stock and scales what is weighed in', () => {
    const scaled = scaleRecipe(medium())
    // 0.5 % from a 10 % stock in 500 mL: a twentieth of the volume.
    expect(scaled.components[0].amount).toBe('25 mL')
    expect(scaled.components[1].amount).toBe('2 mL')
    expect(scaled.components[2].amount).toBe('2.1 g')
    expect(scaled.makeUp).toBe('473 mL RPMI')
    expect(scaled.problem).toBeNull()
  })

  it('halves everything for half a batch, and doubles it for two', () => {
    const half = scaleRecipe(medium(), 250, 'mL')
    expect(half.factor).toBeCloseTo(0.5)
    expect(half.components[0].amount).toBe('12.5 mL')
    expect(half.components[2].amount).toBe('1.05 g')
    const litre = scaleRecipe(medium(), 1, 'L')
    expect(litre.components[0].amount).toBe('50 mL')
    expect(litre.components[2].amount).toBe('4.2 g')
  })

  it('says so when the stocks do not fit in the batch', () => {
    const bad = newRecipe('Too strong', {
      volume: 10,
      volume_unit: 'mL',
      components: [newComponent({ name: 'X', stock: 2, final: 1.5, unit: 'mM' }), newComponent({ name: 'Y', stock: 2, final: 1, unit: 'mM' })],
    })
    expect(scaleRecipe(bad).problem).toMatch(/more than the 10 mL/)
  })

  it('writes a volume in the unit that suits it', () => {
    expect(volumeText(2)).toBe('2 L')
    expect(volumeText(0.025)).toBe('25 mL')
    expect(volumeText(0.0000004)).toBe('0.4 µL')
  })
})

describe('feeding the calculator', () => {
  it('hands over only the components made up from a stock, in the calculator’s own units', () => {
    const inputs = calculatorInputs(medium(), 250, 'mL')
    expect(inputs.volume).toBe('250')
    expect(inputs.volume__unit).toBe('ml')
    expect(inputs.diluent).toBe('medium')
    expect(inputs.components).toEqual([
      { name: 'Albumax', stock: '10', final: '0.5', unit: '%' },
      { name: 'Hypoxanthine', stock: '50', final: '0.2', unit: 'mM' },
    ])
  })
})

describe('finding a recipe', () => {
  const book = [medium(), newRecipe('TAE 50×', { kind: 'buffer', tags: ['gel'], components: [newComponent({ name: 'Tris base', amount: 242, amountUnit: 'g' })] })]

  it('matches a name first, then a tag, then a component', () => {
    expect(searchRecipes('complete', book).map((r) => r.name)).toEqual(['Complete medium'])
    expect(searchRecipes('gel', book).map((r) => r.name)).toEqual(['TAE 50×'])
    expect(searchRecipes('tris', book).map((r) => r.name)).toEqual(['TAE 50×'])
    expect(searchRecipes('nothing like it', book)).toEqual([])
  })

  it('lists every tag once', () => {
    expect(allTags(book)).toEqual(['culture', 'falciparum', 'gel'])
  })

  it('finds the recipe a step means by its link, or by an unambiguous name', () => {
    expect(recipeFor({ recipeId: book[1].id, name: 'anything' }, book)?.name).toBe('TAE 50×')
    expect(recipeFor({ name: 'complete medium' }, book)?.name).toBe('Complete medium')
    expect(recipeFor({ name: 'unknown' }, book)).toBeUndefined()
  })

  it('leaves an archived recipe out', () => {
    const gone = [{ ...book[0], deleted_at: new Date().toISOString() }, book[1]]
    expect(searchRecipes('', gone).map((r) => r.name)).toEqual(['TAE 50×'])
    expect(recipeFor({ name: 'complete medium' }, gone)).toBeUndefined()
  })
})

describe('reading a row', () => {
  it('fills in what a row from the server does not say, and keeps what it does', () => {
    const r = toRecipe({ id: 'r1', name: 'Mystery', kind: 'potion', components: 'not a list', volume: -5 })
    expect(r.kind).toBe('other')
    expect(r.components).toEqual([])
    expect(r.volume).toBe(500)
    expect(r.volume_unit).toBe('mL')
    expect(recipeLine(r)).toBe('Other · 500 mL · 0 components')
  })
})
