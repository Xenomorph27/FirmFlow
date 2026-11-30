import { api } from "@/lib/http";
import { aiStatus } from "@/lib/ai/provider";

export const GET = api(async () => aiStatus());
