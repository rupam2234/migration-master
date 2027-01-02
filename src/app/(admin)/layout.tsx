import { Header } from "@/components";
import styles from "./style.module.css";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const navItems = [
    { link: "/admin", title: "Overview" },
    { link: "#", title: "Users", disabled: true },
    { link: "#", title: "Migrations", disabled: true },
    { link: "#", title: "Payments", disabled: true },
    { link: "#", title: "Settings", disabled: true },
  ];

  return (
    <div className={styles["admin-root"]}>
      <Header nav items={navItems} admin />
      <main className={styles["admin-main"]}>{children}</main>
    </div>
  );
}
