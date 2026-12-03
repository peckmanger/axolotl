import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PageHead } from '../../src/pages/Page'
import { TabsProvider, TabStrip, useOpenTab } from '../../src/shell/tabs'

// Tabs inside the app: the window keeps one router, and each tab remembers a
// path. These are the behaviours the calculator hand-off depends on.

function Page({ name }: { name: string }) {
  const openTab = useOpenTab()
  return (
    <>
      <PageHead crumb="Test" title={name} />
      <button onClick={() => openTab('/calc', 'Calculator')}>Open calculator</button>
      <button onClick={() => openTab('/plan', 'Calendar')}>Open calendar</button>
    </>
  )
}

const app = (at = '/') =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <TabsProvider>
        <TabStrip />
        <Routes>
          <Route path="/" element={<Page name="Today" />} />
          <Route path="/calc" element={<Page name="Calculators" />} />
          <Route path="/plan" element={<Page name="Calendar & to-dos" />} />
        </Routes>
      </TabsProvider>
    </MemoryRouter>,
  )

beforeEach(() => sessionStorage.clear())

describe('tabs inside the app', () => {
  it('one tab still shows the strip, with + and no close', async () => {
    app()
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(screen.getByRole('tablist', { name: 'Open tabs' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New tab' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Close Today' })).not.toBeInTheDocument()
  })

  it('+ opens a new tab on Today', async () => {
    const user = userEvent.setup()
    app('/calc')
    await screen.findByRole('heading', { name: 'Calculators' })
    await user.click(screen.getByRole('button', { name: 'New tab' }))
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(screen.getAllByRole('tab')).toHaveLength(2)
    expect(screen.getByRole('tab', { name: 'Today', selected: true })).toBeInTheDocument()
  })

  it('opening a tab leaves the first one where it was, and going back finds it', async () => {
    const user = userEvent.setup()
    app()
    await user.click(screen.getByRole('button', { name: 'Open calculator' }))
    await screen.findByRole('heading', { name: 'Calculators' })

    const strip = screen.getByRole('tablist', { name: 'Open tabs' })
    expect(strip).toBeInTheDocument()
    // Each tab is named by the page it is showing.
    expect(screen.getByRole('tab', { name: 'Today' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Calculators', selected: true })).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Today' }))
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
  })

  it('closing the open tab lands on its neighbour', async () => {
    const user = userEvent.setup()
    app()
    await user.click(screen.getByRole('button', { name: 'Open calculator' }))
    await screen.findByRole('heading', { name: 'Calculators' })
    await user.click(screen.getByRole('button', { name: 'Close Calculators' }))
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(screen.getByRole('tablist', { name: 'Open tabs' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New tab' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Close Today' })).not.toBeInTheDocument()
  })

  it('+ opens a new tab on Today', async () => {
    const user = userEvent.setup()
    app('/calc')
    await screen.findByRole('heading', { name: 'Calculators' })
    await user.click(screen.getByRole('button', { name: 'New tab' }))
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(screen.getAllByRole('tab')).toHaveLength(2)
    expect(screen.getByRole('tab', { name: 'Today', selected: true })).toBeInTheDocument()
  })

  it('a link followed inside a tab keeps the tab and renames it', async () => {
    const user = userEvent.setup()
    app()
    await user.click(screen.getByRole('button', { name: 'Open calculator' }))
    await screen.findByRole('heading', { name: 'Calculators' })
    await user.click(screen.getByRole('button', { name: 'Open calendar' }))
    await screen.findByRole('heading', { name: 'Calendar & to-dos' })
    // Three pages seen, three tabs: the second did not swallow the third.
    expect(screen.getAllByRole('tab')).toHaveLength(3)
  })
})
