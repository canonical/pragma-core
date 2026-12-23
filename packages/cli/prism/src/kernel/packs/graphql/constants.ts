/**
 * The schema's page-size clamp for Relay connections. ke-graphql's
 * `MAX_PAGE_SIZE`; stated explicitly on generated connection selections to make
 * the fetched window visible. The schema clamps regardless, so an inlined value
 * only affects the stated bound, never correctness.
 */
export const MAX_PAGE_SIZE = 100;
