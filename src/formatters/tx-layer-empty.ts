export function uncheckedTxLayerMessage(res: {
  coverage?: "covered" | "covered_no_data" | "not_covered";
  parcels_total?: number | null;
}): string | undefined {
  if (res.coverage !== "not_covered") return undefined;
  if (res.parcels_total === 0) {
    return "This transaction has no linked parcel, or the id was not found. This layer could not be checked.";
  }
  return "We could not confirm that every parcel linked to this transaction was checked for this layer. An empty result is not proof that nothing is there.";
}
