/**
 * Pass-through layout. It exists so that not-found.tsx / error.tsx of this group are an ordinary
 * nested boundary: Next 14 renders a *root* layout's not-found as an empty page when the app
 * has several root layouts (CRM + site).
 */
export default function SitePagesLayout({ children }: { children: React.ReactNode }) {
  return children;
}