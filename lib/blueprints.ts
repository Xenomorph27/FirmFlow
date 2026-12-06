/**
 * Recurring compliance workflow blueprints: the stage pipeline a filing goes through.
 * Each stage has an owner role and a due-date offset (days relative to the filing's due date).
 *   preparer = the item's assignee · reviewer = the client's manager · partner = the client's partner
 * Copied into the `blueprints` table on first start; edited on the Templates page.
 */
export type StageRole = "preparer" | "reviewer" | "partner";
export type StageDef = { title: string; role: StageRole; offset: number };
export type BlueprintDef = { key: string; title: string; codes: string[]; stages: StageDef[] };

export const STAGE_ROLE_LABEL: Record<StageRole, string> = { preparer: "Preparer", reviewer: "Reviewer", partner: "Partner" };

export const DEFAULT_BLUEPRINTS: BlueprintDef[] = [
  {
    key: "gst_monthly",
    title: "Monthly / quarterly GST",
    codes: ["GSTR1", "GSTR3B", "GSTR1Q", "GSTR3BQ", "IFF", "PMT06", "CMP08"],
    stages: [
      { title: "Collect sales and purchase registers", role: "preparer", offset: -6 },
      { title: "Reconcile books with GSTR-2B", role: "preparer", offset: -4 },
      { title: "Prepare return and tax working", role: "preparer", offset: -2 },
      { title: "Reviewer check", role: "reviewer", offset: -1 },
      { title: "File and save the ARN", role: "preparer", offset: 0 },
    ],
  },
  {
    key: "tds_quarterly",
    title: "Quarterly TDS / TCS statement",
    codes: ["TDSRET"],
    stages: [
      { title: "Collect challans and deductee details", role: "preparer", offset: -10 },
      { title: "Match challans with OLTAS / TRACES", role: "preparer", offset: -7 },
      { title: "Prepare in RPU and validate with FVU", role: "preparer", offset: -4 },
      { title: "Reviewer check", role: "reviewer", offset: -2 },
      { title: "File and download Form 16A", role: "preparer", offset: 0 },
    ],
  },
  {
    key: "advance_tax",
    title: "Advance tax instalment",
    codes: ["ADVTAX"],
    stages: [
      { title: "Get year-to-date figures from the client", role: "preparer", offset: -10 },
      { title: "Estimate income and tax payable", role: "preparer", offset: -6 },
      { title: "Approve the estimate", role: "reviewer", offset: -3 },
      { title: "Send challan details to the client", role: "preparer", offset: -2 },
      { title: "Confirm payment and save the challan", role: "preparer", offset: 0 },
    ],
  },
  {
    key: "itr_audit",
    title: "ITR and tax audit",
    codes: ["TAXAUDIT", "TP3CEB", "ITR"],
    stages: [
      { title: "Collect documents (checklist)", role: "preparer", offset: -30 },
      { title: "Finalise books and trial balance", role: "preparer", offset: -20 },
      { title: "Audit / computation working papers", role: "preparer", offset: -12 },
      { title: "Reviewer check", role: "reviewer", offset: -6 },
      { title: "Partner approval", role: "partner", offset: -3 },
      { title: "File, generate UDIN and save acknowledgement", role: "preparer", offset: 0 },
    ],
  },
  {
    key: "roc_annual",
    title: "ROC / LLP filing",
    codes: ["AOC4", "MGT7", "LLP11", "LLP8", "DPT3", "MSME1", "DIRKYC"],
    stages: [
      { title: "Collect financials, registers and resolutions", role: "preparer", offset: -15 },
      { title: "Prepare the form and attachments", role: "preparer", offset: -8 },
      { title: "Get director / partner DSC signatures", role: "preparer", offset: -4 },
      { title: "Reviewer check", role: "reviewer", offset: -2 },
      { title: "File and save the SRN", role: "preparer", offset: 0 },
    ],
  },
];
