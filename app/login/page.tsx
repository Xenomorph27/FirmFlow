import Image from "next/image";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { MAIN_ACCOUNTS } from "@/lib/roster";
import { db, DEMO_PASSWORD_SET, HOSTED, ONE_CLICK, SEED_PASSWORD } from "@/lib/db";
import { LoginForm } from "@/components/LoginForm";
import { ROLE_LABEL } from "@/lib/format";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  // Seeded demo accounts. With ONE_CLICK a card signs straight in (the server checks the account is one of these);
  // otherwise it fills the form, and only the local copy fills in the password: the hosted copy's password is a
  // secret set in Vercel and never sent to the browser.
  // Only the five main accounts; everyone else on the team signs in with their own email.
  const demo = db()
    .prepare(`SELECT name, email, role FROM users WHERE active = 1 AND email IN (${MAIN_ACCOUNTS.map(() => "?").join(",")}) ORDER BY id`)
    .all(...MAIN_ACCOUNTS) as { name: string; email: string; role: string }[];

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-12">
      <div className="grid w-full max-w-5xl items-center gap-12 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="flex items-center gap-3 text-2xl font-extrabold tracking-tight">
            <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-white ring-1 ring-slate-900/10 shadow-sm">
              <Image src="/logo.png" alt="" width={40} height={40} priority className="size-full scale-[1.3] object-cover" />
            </span>
            FirmFlow
          </div>
          <h1 className="mt-8 text-balance text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl">
            Run your compliance practice <span className="bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 bg-clip-text text-transparent">from one place.</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-slate-600">
            Standard automation for every recurring GST, income tax, TDS, ROC and payroll filing, and special
            automation for one-off work: tickets that end in a client invoice and a worker payout.
          </p>
          <ul className="mt-7 space-y-2 text-sm font-bold text-emerald-700">
            {["Due dates from rules you can edit when extensions come", "Every approval recorded with who and when", "An AI agent that asks before it changes anything"].map((t) => (
              <li key={t} className="flex items-center gap-2">
                <span className="grid size-5 place-items-center rounded-full bg-emerald-600 text-[11px] text-white" aria-hidden>
                  ✓
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <LoginForm
          demo={demo.map((d) => ({ ...d, roleLabel: ROLE_LABEL[d.role] }))}
          demoPassword={HOSTED ? undefined : SEED_PASSWORD}
          signInOff={HOSTED && !DEMO_PASSWORD_SET}
          oneClick={ONE_CLICK}
        />
      </div>
    </div>
  );
}
