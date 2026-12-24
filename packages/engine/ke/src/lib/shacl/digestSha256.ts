/**
 * The SHA-256 digest of a text, read as UTF-8, as 64 lowercase hexadecimal
 * digits. It is computed by the platform's Web Crypto
 * (`crypto.subtle.digest`), which is asynchronous.
 *
 * @throws When the platform has no `crypto.subtle`: a browser gives it only
 * to a secure context, a page served over HTTPS or from localhost.
 */
export default async function digestSha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
