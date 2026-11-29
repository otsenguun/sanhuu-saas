/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" бол mock API ашиглана */
  readonly VITE_API_MOCK?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
