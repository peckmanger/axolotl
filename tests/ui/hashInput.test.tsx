import { describe, expect, it } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashInput, HashScopeProvider, TokenText } from '../../src/protocols/HashInput'

function Field({ others = [] as string[] }) {
  const [v, setV] = useState('')
  return (
    <HashScopeProvider value={() => [...others, v]}>
      <HashInput aria-label="Step" value={v} onChange={setV} />
      <output data-testid="out">{v}</output>
    </HashScopeProvider>
  )
}

describe('# menu', () => {
  it('numbers a new tube after the ones in the protocol', async () => {
    const user = userEvent.setup()
    render(<Field others={['{{Tube 1}} {{Tube 2}}']} />)
    await user.type(screen.getByLabelText('Step'), 'Add to #Tu')
    expect(screen.getByRole('listbox', { name: 'Commands' })).toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('option', { name: /New Tube 3/ })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Tube 1/ })).toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('out')).toHaveTextContent('Add to {{Tube 3}}')
  })

  it('asks for a time and the day', async () => {
    const user = userEvent.setup()
    render(<Field />)
    await user.type(screen.getByLabelText('Step'), '#Time')
    await user.keyboard('{Enter}')
    await user.selectOptions(screen.getByLabelText('Which day'), '1')
    await user.click(screen.getByRole('button', { name: 'Insert' }))
    expect(screen.getByTestId('out')).toHaveTextContent('{{Time +1d 09:00}}')
  })

  it('types a snippet out in full', async () => {
    const user = userEvent.setup()
    render(<Field />)
    await user.type(screen.getByLabelText('Step'), 'Leave at #RT')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('out')).toHaveTextContent('Leave at room temperature')
  })

  it('shows tokens as words', () => {
    render(<p>
      <TokenText text="Into {{Tube 4}} at {{Temp 37 °C}}" />
    </p>)
    expect(screen.getByText('Tube 4')).toHaveClass('htok-counter')
    expect(screen.getByText('37 °C')).toHaveClass('htok-value')
  })
})
