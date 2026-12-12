import { ensureAdmin } from "./actions"
import { AdminSidebar } from "./admin-sidebar"
import styles from "./workspace.module.css"

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await ensureAdmin()
  return (
    <div className={styles.workspace}>
      <AdminSidebar isBotAdmin={!!user.isBotAdmin} permissions={user.permissions ?? []} />
      <div className={styles.content}>{children}</div>
    </div>
  )
}
