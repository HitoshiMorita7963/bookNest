import { cookies } from "next/headers";
import { PAGE_FORMAT_COOKIE, parsePageFormat } from "@/lib/page-format";

/** この端末で選んでいるページの形 */
export async function currentPageFormat() {
  return parsePageFormat((await cookies()).get(PAGE_FORMAT_COOKIE)?.value);
}
