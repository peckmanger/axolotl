export const config = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  demo: import.meta.env.VITE_DEMO === '1',
}

export const isConfigured = () => config.demo || Boolean(config.supabaseUrl && config.supabaseAnonKey)
