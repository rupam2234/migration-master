import { ArrowRight } from "lucide-react";
import { Container, Logo } from "..";
import styles from "@/app/(home)/style.module.css";
import Link from "next/link";

interface HeaderProps {
  nav: boolean;
  items?: {
    title: string;
    link: string;
    disabled?: boolean;
  }[];
  admin?: boolean;
}

const Header = ({ nav, items, admin = false }: HeaderProps) => {
  return (
    <Container>
      <header className={`${styles["mm-nav"]}`}>
        <div
          className={`${styles["mm-nav-inner"]} ${styles["mm-shell"]}`}
          style={{ maxWidth: 1180, margin: "0 auto", width: "100%" }}
        >
          <Logo />
          {nav && (
            <nav className={styles["mm-nav-links"]} aria-label="Primary">
              {items?.map((x) => (
                x.disabled ? (
                  <span
                    key={x.title}
                    className={`${styles["mm-nav-link"]} ${styles["mm-nav-link-disabled"]}`}
                  >
                    {x.title}
                  </span>
                ) : (
                  <Link
                    key={x.title}
                    className={styles["mm-nav-link"]}
                    href={x.link}
                  >
                    {x.title}
                  </Link>
                )
              ))}
            </nav>
          )}
          {admin ? (
            <form action="/api/db/user/sign-out" method="POST">
              <button
                type="submit"
                className={`${styles["mm-btn"]} ${styles["mm-btn-primary"]}`}
              >
                Logout
              </button>
            </form>
          ) : (
            <Link
              className={`${styles["mm-btn"]} ${styles["mm-btn-primary"]}`}
              href="/dashboard"
            >
              Start your migration <ArrowRight size={15} />
            </Link>
          )}
        </div>
      </header>
    </Container>
  );
};

export default Header;
