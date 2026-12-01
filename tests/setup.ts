import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/react'

// Testing Library waits one second by default. These tests drive the real
// app — IndexedDB, the folder mirror, the sync engine — and the database
// tests run a real Postgres in a worker beside them, so a correct test can
// miss that second on a loaded machine and fail for no reason. A longer wait
// costs nothing when the app behaves, and the suite stopped failing at random.
configure({ asyncUtilTimeout: 15000 })
