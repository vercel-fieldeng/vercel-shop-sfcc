// The card types of an SFCC site's default credit card payment method, by the digits a card number starts with.
const CARD_TYPES: Array<{ pattern: RegExp; type: string }> = [
  { pattern: /^4/, type: "Visa" },
  { pattern: /^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/, type: "Master Card" },
  { pattern: /^3[47]/, type: "Amex" },
  { pattern: /^(6011|65|64[4-9])/, type: "Discover" },
];

export interface SfccPaymentCard {
  cardType?: string;
  holder: string;
  maskedNumber: string;
}

// A card as SFCC's payment card request takes it. The number itself stays behind: only its last four digits go out, behind a mask, with the card type its first digits name.
export function toSfccPaymentCard(holder: string, cardNumber: string): SfccPaymentCard {
  const cardType = CARD_TYPES.find(({ pattern }) => pattern.test(cardNumber))?.type;
  return {
    ...(cardType ? { cardType } : {}),
    holder,
    maskedNumber: `${"*".repeat(Math.max(cardNumber.length - 4, 0))}${cardNumber.slice(-4)}`,
  };
}
