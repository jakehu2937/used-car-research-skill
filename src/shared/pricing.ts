import type {
  NewPriceBreakdown,
  PriceComparison,
  VehicleListing,
} from "./types";

function sumInstalledOptions(breakdown: NewPriceBreakdown): number {
  return breakdown.factoryOptions
    .filter((option) => option.installed)
    .reduce((sum, option) => sum + option.price, 0);
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes transparent sticker-price and out-the-door comparisons.
 * Every component stays separate so an estimate cannot be mistaken for an
 * original transaction price.
 */
export function compareWithNewPrices(
  used: Pick<VehicleListing, "price">,
  original?: NewPriceBreakdown,
  current?: NewPriceBreakdown,
): PriceComparison {
  const notes = [
    "Original MSRP is the sticker price, not the first owner's transaction price.",
    "Out-the-door price uses the entered tax rate and fees. States treat incentives, trade-ins, and fees differently.",
  ];

  const configured = (value?: NewPriceBreakdown): number | undefined => {
    if (!value?.baseMsrp) return undefined;
    return (
      value.baseMsrp +
      sumInstalledOptions(value) +
      (value.destinationFee ?? 0)
    );
  };

  const originalConfiguredMsrp = configured(original);
  const currentConfiguredMsrp = configured(current);

  let estimatedOutTheDoor: number | undefined;
  if (currentConfiguredMsrp !== undefined && current) {
    const preTax =
      currentConfiguredMsrp +
      (current.dealerAccessories ?? 0) +
      (current.marketAdjustment ?? 0) -
      (current.incentives ?? 0);
    estimatedOutTheDoor = roundMoney(
      Math.max(preTax, 0) * (1 + (current.taxRate ?? 0)) +
      (current.titleAndRegistration ?? 0) +
      (current.dealerDocFee ?? 0),
    );
  }

  const savings = (reference?: number): [number?, number?] => {
    if (!reference || reference <= 0) return [];
    const amount = roundMoney(reference - used.price);
    return [amount, (amount / reference) * 100];
  };

  const [savingsVsOriginal, savingsVsOriginalPercent] =
    savings(originalConfiguredMsrp);
  const [savingsVsCurrent, savingsVsCurrentPercent] =
    savings(currentConfiguredMsrp);

  return {
    usedPrice: used.price,
    originalConfiguredMsrp,
    currentConfiguredMsrp,
    estimatedOutTheDoor,
    savingsVsOriginal,
    savingsVsOriginalPercent,
    savingsVsCurrent,
    savingsVsCurrentPercent,
    formulaNotes: notes,
  };
}
