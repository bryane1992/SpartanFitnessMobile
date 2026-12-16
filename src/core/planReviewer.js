// Full training profiles are excluded from the cloud API. The offline
// training suite and the opt-in synthetic language suite replace this path.
export async function reviewPlan() {
  throw Error('Full profiles cannot be sent to the production coach. Use the synthetic offline evaluation.');
}
