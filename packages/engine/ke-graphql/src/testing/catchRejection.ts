/**
 * What `promise` rejects with; throws when it resolves. Internal test support,
 * never shipped in dist.
 */
export default async function catchRejection(
  promise: Promise<unknown>,
): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("the promise did not reject");
}
