/**
 * The firm's people, seeded into every fresh copy. Each entry is a name and what the person is (their title);
 * `role` is only what FirmFlow lets them do (admins: Prasad, Kenil and Maulik). The demo seeds build their
 * sample work around partner@, manager@, hitesh@ and janvi@; only staff and managers can be assigned work.
 * The last three are outside the firm (another practice, or a past affiliation), so they are listed but can't
 * sign in or be assigned work.
 *
 * Changing a role, title or active flag here: also bump ROSTER_VERSION, so existing copies pick it up.
 */
export type RosterPerson = {
  name: string;
  email: string;
  role: "admin" | "partner" | "manager" | "staff";
  title: string;
  active: boolean;
};

const p = (name: string, email: string, role: RosterPerson["role"], title: string, active = true): RosterPerson => ({
  name,
  email,
  role,
  title,
  active,
});

export const ROSTER: RosterPerson[] = [
  p("Prasad Akhani", "admin@firmflow.local", "admin", "Partner (FCA)"),
  p("Kenil Thakkar", "partner@firmflow.local", "admin", "Partner (FCA, DISA, Registered Valuer)"),
  p("Saunak Santoki", "manager@firmflow.local", "manager", "Chartered Accountant (ICAI Member)"),
  p("Maulik Shah", "maulik@firmflow.local", "admin", "CA Finalist (Group-2 Cleared)"),
  p("Janvi Sabhaya", "janvi@firmflow.local", "staff", "CA Finalist"),
  p("Niranjan Gupta", "niranjan@firmflow.local", "partner", "Partner (ACA)"),
  p("Aakash Prajapati", "aakash@firmflow.local", "staff", "Tax & Compliance Consultant"),
  p("Gautam Dabhi", "gautam@firmflow.local", "staff", "CA Finalist"),
  p("Hitesh Chaudhary", "hitesh@firmflow.local", "staff", "CA Finalist / Articled Assistant"),
  p("Mayur Thakkar", "mayur@firmflow.local", "staff", "CA Finalist / Article Assistant"),
  p("Shlok Upmanyu", "shlok@firmflow.local", "staff", "CA Finalist / Articled Assistant"),
  p("Navin Panwar", "navin@firmflow.local", "staff", "CA Finalist / Article Assistant"),
  p("Hemant Suthar", "hemant@firmflow.local", "staff", "CA Aspirant"),
  p("Arpit Parikh", "arpit@firmflow.local", "partner", "Partner (Listed at P S P A & Associates LLP)", false),
  p("Mohammad Ubaid", "ubaid@firmflow.local", "staff", "Article Trainee (Listed at B R I S K A & Associates LLP)", false),
  p("Sambhav Raichandani", "sambhav@firmflow.local", "staff", "Article Trainee (Listed at B R I S K A & Associates LLP)", false),
];

/** Bump when a role, title or active flag above changes; existing copies then copy them from this list once. */
export const ROSTER_VERSION = 2;

/** One-click shortcuts on the sign-in page, one or more per kind of access (everyone else signs in by email). */
export const MAIN_ACCOUNTS = [
  "admin@firmflow.local",
  "partner@firmflow.local",
  "maulik@firmflow.local",
  "niranjan@firmflow.local",
  "manager@firmflow.local",
  "hitesh@firmflow.local",
  "janvi@firmflow.local",
];

/** Earlier demo names, mapped to who replaced them (used once to update an existing copy). */
export const RENAMED: [oldName: string, oldEmail: string, newEmail: string][] = [
  ["Asha Verma", "admin@firmflow.local", "admin@firmflow.local"],
  ["Rohan Mehta", "partner@firmflow.local", "partner@firmflow.local"],
  ["Neha Kapoor", "manager@firmflow.local", "manager@firmflow.local"],
  ["Arjun Rao", "arjun@firmflow.local", "maulik@firmflow.local"],
  ["Priya Iyer", "priya@firmflow.local", "janvi@firmflow.local"],
];
