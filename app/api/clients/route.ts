import { api, jsonBody } from "@/lib/http";
import { saveClientProfile } from "@/lib/compliance/service";

/** Create a client with its compliance profile; its calendar is generated straight away. */
export const POST = api(async (req, user) => ({ id: saveClientProfile(user, null, await jsonBody(req)) }));
