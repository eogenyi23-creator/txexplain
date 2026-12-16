/**
 * Maps Stellar transaction and operation result codes to plain-English
 * sentences and actionable hints.
 *
 * The same data is used by the docs:errors script to generate
 * docs/error-codes.md. Any code not listed here produces "no explanation
 * known" per the spec.
 */

export interface CodeEntry {
  code: string;
  sentence: string;
  hint: string;
}

// Transaction-level codes
export const TX_CODES: Record<string, CodeEntry> = {
  txSuccess: {
    code: "txSuccess",
    sentence: "The transaction succeeded.",
    hint: "No action needed.",
  },
  txFailed: {
    code: "txFailed",
    sentence: "One or more operations failed.",
    hint: "Check each operation result below for the specific cause.",
  },
  txTooEarly: {
    code: "txTooEarly",
    sentence: "The transaction's minimum time bound has not yet passed.",
    hint: "Wait until the minTime timestamp before submitting.",
  },
  txTooLate: {
    code: "txTooLate",
    sentence: "The transaction has expired: its maximum time bound is in the past.",
    hint: "Rebuild the transaction with a later or no expiry.",
  },
  txMissingOperation: {
    code: "txMissingOperation",
    sentence: "The transaction has no operations.",
    hint: "Add at least one operation before submitting.",
  },
  txBadSeq: {
    code: "txBadSeq",
    sentence: "The transaction sequence number does not match the account's current sequence.",
    hint: "Reload the account and rebuild the transaction with the current sequence number.",
  },
  txBadAuth: {
    code: "txBadAuth",
    sentence: "There are too few valid signatures, or the wrong keys signed.",
    hint: "Check that all required signers have signed and that thresholds are met.",
  },
  txInsufficientBalance: {
    code: "txInsufficientBalance",
    sentence: "The source account does not have enough XLM to pay the fee and maintain the minimum balance.",
    hint: "Fund the account or reduce the transaction fee.",
  },
  txNoAccount: {
    code: "txNoAccount",
    sentence: "The source account does not exist on the ledger.",
    hint: "Create and fund the account before transacting.",
  },
  txInsufficientFee: {
    code: "txInsufficientFee",
    sentence: "The fee offered is below the network's current base fee.",
    hint: "Increase the fee to at least the current base fee and resubmit.",
  },
  txBadAuthExtra: {
    code: "txBadAuthExtra",
    sentence: "The transaction has more signatures than required.",
    hint: "Remove the extra signatures or verify that all signers are authorised.",
  },
  txInternalError: {
    code: "txInternalError",
    sentence: "An unexpected internal error occurred on the network.",
    hint: "This is a network-side issue. Try resubmitting after a short delay.",
  },
  txNotSupported: {
    code: "txNotSupported",
    sentence: "The transaction type or an operation is not supported by the current ledger version.",
    hint: "Check the network's protocol version and that all operations are supported.",
  },
  txBadSponsorship: {
    code: "txBadSponsorship",
    sentence: "A sponsorship relationship in the transaction is invalid.",
    hint: "Review begin/end sponsoring blocks and ensure they are balanced.",
  },
  txBadMinSeqAgeOrGap: {
    code: "txBadMinSeqAgeOrGap",
    sentence: "The transaction does not meet the account's minimum sequence age or ledger gap requirement.",
    hint: "Wait for the required ledgers to pass or update the account's sequence constraints.",
  },
  txMalformed: {
    code: "txMalformed",
    sentence: "The transaction envelope is malformed.",
    hint: "Verify the XDR is valid and all fields are within allowed ranges.",
  },
  txSorobanInvalid: {
    code: "txSorobanInvalid",
    sentence: "A Soroban-specific field in the transaction is invalid.",
    hint: "Check resource limits, footprint, and auth entries.",
  },
  txFeeBumpInnerSuccess: {
    code: "txFeeBumpInnerSuccess",
    sentence: "The fee-bump inner transaction succeeded.",
    hint: "No action needed.",
  },
  txFeeBumpInnerFailed: {
    code: "txFeeBumpInnerFailed",
    sentence: "The fee-bump inner transaction failed.",
    hint: "Check the inner transaction result for the specific cause.",
  },
};

// Operation-level codes, keyed by "<operationType>/<code>"
export const OP_CODES: Record<string, CodeEntry> = {
  // payment
  "payment/paymentSuccess": {
    code: "paymentSuccess",
    sentence: "Payment succeeded.",
    hint: "No action needed.",
  },
  "payment/paymentMalformed": {
    code: "paymentMalformed",
    sentence: "The payment operation is malformed.",
    hint: "Verify the destination, asset, and amount fields.",
  },
  "payment/paymentUnderfunded": {
    code: "paymentUnderfunded",
    sentence: "The source account does not have enough of the asset to send.",
    hint: "Top up the balance or reduce the payment amount.",
  },
  "payment/paymentSrcNoTrust": {
    code: "paymentSrcNoTrust",
    sentence: "The source account has no trustline for this asset.",
    hint: "Add a trustline for the asset on the source account first.",
  },
  "payment/paymentSrcNotAuthorized": {
    code: "paymentSrcNotAuthorized",
    sentence: "The source account is not authorised to send this asset.",
    hint: "Contact the asset issuer to request authorisation.",
  },
  "payment/paymentNoDestination": {
    code: "paymentNoDestination",
    sentence: "The destination account does not exist.",
    hint: "Create the destination account first (use createAccount for XLM).",
  },
  "payment/paymentNoTrust": {
    code: "paymentNoTrust",
    sentence: "The destination account has no trustline for this asset.",
    hint: "Ask the recipient to add a trustline for the asset.",
  },
  "payment/paymentNotAuthorized": {
    code: "paymentNotAuthorized",
    sentence: "The destination account is not authorised to receive this asset.",
    hint: "Contact the asset issuer to request authorisation for the destination.",
  },
  "payment/paymentLineFull": {
    code: "paymentLineFull",
    sentence: "The destination account's trustline for this asset is full.",
    hint: "Ask the recipient to increase their trustline limit or free up space.",
  },
  "payment/paymentNoIssuer": {
    code: "paymentNoIssuer",
    sentence: "The asset issuer does not exist.",
    hint: "Verify the asset issuer's account key.",
  },

  // createAccount
  "createAccount/createAccountSuccess": {
    code: "createAccountSuccess",
    sentence: "Account creation succeeded.",
    hint: "No action needed.",
  },
  "createAccount/createAccountMalformed": {
    code: "createAccountMalformed",
    sentence: "The createAccount operation is malformed.",
    hint: "Verify the destination and starting balance fields.",
  },
  "createAccount/createAccountUnderfunded": {
    code: "createAccountUnderfunded",
    sentence: "The source account does not have enough XLM to fund the new account.",
    hint: "Increase the starting balance or fund the source account.",
  },
  "createAccount/createAccountLowReserve": {
    code: "createAccountLowReserve",
    sentence: "The starting balance is below the minimum account reserve.",
    hint: "Provide at least the current minimum reserve (typically 1 XLM base + 0.5 XLM per subentry).",
  },
  "createAccount/createAccountAlreadyExist": {
    code: "createAccountAlreadyExist",
    sentence: "The destination account already exists.",
    hint: "Use a payment operation instead if you want to send funds.",
  },

  // changeTrust
  "changeTrust/changeTrustSuccess": {
    code: "changeTrustSuccess",
    sentence: "Change trust succeeded.",
    hint: "No action needed.",
  },
  "changeTrust/changeTrustMalformed": {
    code: "changeTrustMalformed",
    sentence: "The changeTrust operation is malformed.",
    hint: "Verify the asset and limit fields.",
  },
  "changeTrust/changeTrustNoIssuer": {
    code: "changeTrustNoIssuer",
    sentence: "The asset issuer does not exist.",
    hint: "Verify the asset issuer's account key.",
  },
  "changeTrust/changeTrustInvalidLimit": {
    code: "changeTrustInvalidLimit",
    sentence: "The trustline limit is invalid (may be below outstanding balance).",
    hint: "Ensure the limit is at least equal to the current balance.",
  },
  "changeTrust/changeTrustLowReserve": {
    code: "changeTrustLowReserve",
    sentence: "Adding this trustline would put the account below the minimum reserve.",
    hint: "Fund the account with more XLM before adding the trustline.",
  },
  "changeTrust/changeTrustSelfNotAllowed": {
    code: "changeTrustSelfNotAllowed",
    sentence: "An account cannot add a trustline to its own asset.",
    hint: "Use a different account to hold this asset.",
  },
  "changeTrust/changeTrustTrustLineMissing": {
    code: "changeTrustTrustLineMissing",
    sentence: "The trustline does not exist and cannot be updated.",
    hint: "Create the trustline before updating it.",
  },
  "changeTrust/changeTrustCannotDelete": {
    code: "changeTrustCannotDelete",
    sentence: "The trustline cannot be deleted because there is an outstanding balance or offers.",
    hint: "Zero out the balance and cancel any offers on this asset before removing the trustline.",
  },
  "changeTrust/changeTrustNotAuthMaintainLiabilities": {
    code: "changeTrustNotAuthMaintainLiabilities",
    sentence: "The trustline cannot be changed because it is not authorised to maintain liabilities.",
    hint: "Contact the asset issuer to update authorisation.",
  },

  // manageSellOffer
  "manageSellOffer/manageSellOfferSuccess": {
    code: "manageSellOfferSuccess",
    sentence: "Manage sell offer succeeded.",
    hint: "No action needed.",
  },
  "manageSellOffer/manageSellOfferMalformed": {
    code: "manageSellOfferMalformed",
    sentence: "The sell offer operation is malformed.",
    hint: "Verify selling/buying assets, amount, and price.",
  },
  "manageSellOffer/manageSellOfferSellNoTrust": {
    code: "manageSellOfferSellNoTrust",
    sentence: "No trustline for the asset being sold.",
    hint: "Add a trustline for the selling asset.",
  },
  "manageSellOffer/manageSellOfferBuyNoTrust": {
    code: "manageSellOfferBuyNoTrust",
    sentence: "No trustline for the asset being bought.",
    hint: "Add a trustline for the buying asset.",
  },
  "manageSellOffer/manageSellOfferSellNotAuthorized": {
    code: "manageSellOfferSellNotAuthorized",
    sentence: "Not authorised to sell this asset.",
    hint: "Contact the issuer of the selling asset for authorisation.",
  },
  "manageSellOffer/manageSellOfferBuyNotAuthorized": {
    code: "manageSellOfferBuyNotAuthorized",
    sentence: "Not authorised to buy this asset.",
    hint: "Contact the issuer of the buying asset for authorisation.",
  },
  "manageSellOffer/manageSellOfferLineFull": {
    code: "manageSellOfferLineFull",
    sentence: "The buying trustline is full.",
    hint: "Increase the trustline limit for the buying asset.",
  },
  "manageSellOffer/manageSellOfferUnderfunded": {
    code: "manageSellOfferUnderfunded",
    sentence: "Insufficient balance of the selling asset.",
    hint: "Reduce the offer amount or top up the balance.",
  },
  "manageSellOffer/manageSellOfferCrossSelf": {
    code: "manageSellOfferCrossSelf",
    sentence: "This offer would cross one of your own offers.",
    hint: "Cancel the conflicting offer first.",
  },
  "manageSellOffer/manageSellOfferSellNoIssuer": {
    code: "manageSellOfferSellNoIssuer",
    sentence: "The issuer of the selling asset does not exist.",
    hint: "Verify the selling asset issuer key.",
  },
  "manageSellOffer/manageSellOfferBuyNoIssuer": {
    code: "manageSellOfferBuyNoIssuer",
    sentence: "The issuer of the buying asset does not exist.",
    hint: "Verify the buying asset issuer key.",
  },
  "manageSellOffer/manageSellOfferNotFound": {
    code: "manageSellOfferNotFound",
    sentence: "The offer to update or delete was not found.",
    hint: "Verify the offer ID; it may have already been filled or cancelled.",
  },
  "manageSellOffer/manageSellOfferLowReserve": {
    code: "manageSellOfferLowReserve",
    sentence: "Creating this offer would put the account below the minimum reserve.",
    hint: "Fund the account with more XLM.",
  },

  // manageBuyOffer — same structure
  "manageBuyOffer/manageBuyOfferSuccess": {
    code: "manageBuyOfferSuccess",
    sentence: "Manage buy offer succeeded.",
    hint: "No action needed.",
  },
  "manageBuyOffer/manageBuyOfferMalformed": {
    code: "manageBuyOfferMalformed",
    sentence: "The buy offer operation is malformed.",
    hint: "Verify selling/buying assets, buy amount, and price.",
  },
  "manageBuyOffer/manageBuyOfferSellNoTrust": {
    code: "manageBuyOfferSellNoTrust",
    sentence: "No trustline for the asset being sold.",
    hint: "Add a trustline for the selling asset.",
  },
  "manageBuyOffer/manageBuyOfferBuyNoTrust": {
    code: "manageBuyOfferBuyNoTrust",
    sentence: "No trustline for the asset being bought.",
    hint: "Add a trustline for the buying asset.",
  },
  "manageBuyOffer/manageBuyOfferSellNotAuthorized": {
    code: "manageBuyOfferSellNotAuthorized",
    sentence: "Not authorised to sell this asset.",
    hint: "Contact the issuer of the selling asset for authorisation.",
  },
  "manageBuyOffer/manageBuyOfferBuyNotAuthorized": {
    code: "manageBuyOfferBuyNotAuthorized",
    sentence: "Not authorised to buy this asset.",
    hint: "Contact the issuer of the buying asset for authorisation.",
  },
  "manageBuyOffer/manageBuyOfferLineFull": {
    code: "manageBuyOfferLineFull",
    sentence: "The buying trustline is full.",
    hint: "Increase the trustline limit for the buying asset.",
  },
  "manageBuyOffer/manageBuyOfferUnderfunded": {
    code: "manageBuyOfferUnderfunded",
    sentence: "Insufficient balance to fulfil the buy offer.",
    hint: "Reduce the buy amount or top up the balance.",
  },
  "manageBuyOffer/manageBuyOfferCrossSelf": {
    code: "manageBuyOfferCrossSelf",
    sentence: "This offer would cross one of your own offers.",
    hint: "Cancel the conflicting offer first.",
  },
  "manageBuyOffer/manageBuyOfferSellNoIssuer": {
    code: "manageBuyOfferSellNoIssuer",
    sentence: "The issuer of the selling asset does not exist.",
    hint: "Verify the selling asset issuer key.",
  },
  "manageBuyOffer/manageBuyOfferBuyNoIssuer": {
    code: "manageBuyOfferBuyNoIssuer",
    sentence: "The issuer of the buying asset does not exist.",
    hint: "Verify the buying asset issuer key.",
  },
  "manageBuyOffer/manageBuyOfferNotFound": {
    code: "manageBuyOfferNotFound",
    sentence: "The offer to update or delete was not found.",
    hint: "Verify the offer ID.",
  },
  "manageBuyOffer/manageBuyOfferLowReserve": {
    code: "manageBuyOfferLowReserve",
    sentence: "Creating this offer would put the account below the minimum reserve.",
    hint: "Fund the account with more XLM.",
  },

  // pathPaymentStrictReceive
  "pathPaymentStrictReceive/pathPaymentStrictReceiveSuccess": {
    code: "pathPaymentStrictReceiveSuccess",
    sentence: "Path payment (strict receive) succeeded.",
    hint: "No action needed.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveMalformed": {
    code: "pathPaymentStrictReceiveMalformed",
    sentence: "The path payment operation is malformed.",
    hint: "Verify assets, amount, and path fields.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveUnderfunded": {
    code: "pathPaymentStrictReceiveUnderfunded",
    sentence: "The source account does not have enough of the sending asset.",
    hint: "Top up the balance or reduce the destination amount.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveSrcNoTrust": {
    code: "pathPaymentStrictReceiveSrcNoTrust",
    sentence: "The source account has no trustline for the sending asset.",
    hint: "Add a trustline for the sending asset.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveSrcNotAuthorized": {
    code: "pathPaymentStrictReceiveSrcNotAuthorized",
    sentence: "The source account is not authorised to send this asset.",
    hint: "Contact the issuer for authorisation.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveNoDestination": {
    code: "pathPaymentStrictReceiveNoDestination",
    sentence: "The destination account does not exist.",
    hint: "Create the destination account first.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveNoTrust": {
    code: "pathPaymentStrictReceiveNoTrust",
    sentence: "The destination has no trustline for the receiving asset.",
    hint: "Ask the recipient to add a trustline.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveNotAuthorized": {
    code: "pathPaymentStrictReceiveNotAuthorized",
    sentence: "The destination is not authorised to receive this asset.",
    hint: "Contact the issuer for destination authorisation.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveLineFull": {
    code: "pathPaymentStrictReceiveLineFull",
    sentence: "The destination's trustline for this asset is full.",
    hint: "Ask the recipient to increase their limit.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveNoIssuer": {
    code: "pathPaymentStrictReceiveNoIssuer",
    sentence: "An asset issuer in the path does not exist.",
    hint: "Verify issuer keys for all assets in the path.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveTooFewOffers": {
    code: "pathPaymentStrictReceiveTooFewOffers",
    sentence: "There are not enough offers to complete the path payment.",
    hint: "Try a different path, a smaller amount, or wait for more liquidity.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveOfferCrossSelf": {
    code: "pathPaymentStrictReceiveOfferCrossSelf",
    sentence: "The path would cross one of your own offers.",
    hint: "Remove conflicting offers or choose a different path.",
  },
  "pathPaymentStrictReceive/pathPaymentStrictReceiveOverSendmax": {
    code: "pathPaymentStrictReceiveOverSendmax",
    sentence: "The required send amount exceeds the send-max limit.",
    hint: "Increase sendMax or accept a smaller destination amount.",
  },

  // pathPaymentStrictSend
  "pathPaymentStrictSend/pathPaymentStrictSendSuccess": {
    code: "pathPaymentStrictSendSuccess",
    sentence: "Path payment (strict send) succeeded.",
    hint: "No action needed.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendMalformed": {
    code: "pathPaymentStrictSendMalformed",
    sentence: "The path payment strict send operation is malformed.",
    hint: "Verify assets, amounts, and path fields.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendUnderfunded": {
    code: "pathPaymentStrictSendUnderfunded",
    sentence: "The source account does not have enough of the sending asset.",
    hint: "Top up the balance.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendSrcNoTrust": {
    code: "pathPaymentStrictSendSrcNoTrust",
    sentence: "The source account has no trustline for the sending asset.",
    hint: "Add a trustline.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendSrcNotAuthorized": {
    code: "pathPaymentStrictSendSrcNotAuthorized",
    sentence: "The source is not authorised to send this asset.",
    hint: "Contact the issuer.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendNoDestination": {
    code: "pathPaymentStrictSendNoDestination",
    sentence: "The destination account does not exist.",
    hint: "Create the destination account first.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendNoTrust": {
    code: "pathPaymentStrictSendNoTrust",
    sentence: "The destination has no trustline for the receiving asset.",
    hint: "Ask the recipient to add a trustline.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendNotAuthorized": {
    code: "pathPaymentStrictSendNotAuthorized",
    sentence: "The destination is not authorised to receive.",
    hint: "Contact the issuer.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendLineFull": {
    code: "pathPaymentStrictSendLineFull",
    sentence: "The destination trustline is full.",
    hint: "Ask the recipient to increase their limit.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendNoIssuer": {
    code: "pathPaymentStrictSendNoIssuer",
    sentence: "An asset issuer in the path does not exist.",
    hint: "Verify issuer keys.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendTooFewOffers": {
    code: "pathPaymentStrictSendTooFewOffers",
    sentence: "Not enough offers to complete the path.",
    hint: "Try a different path or wait for liquidity.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendOfferCrossSelf": {
    code: "pathPaymentStrictSendOfferCrossSelf",
    sentence: "The path would cross one of your own offers.",
    hint: "Remove conflicting offers.",
  },
  "pathPaymentStrictSend/pathPaymentStrictSendUnderDestmin": {
    code: "pathPaymentStrictSendUnderDestmin",
    sentence: "The received amount would be below the minimum destination amount.",
    hint: "Lower destMin or choose a path with more liquidity.",
  },

  // setOptions
  "setOptions/setOptionsSuccess": {
    code: "setOptionsSuccess",
    sentence: "Set options succeeded.",
    hint: "No action needed.",
  },
  "setOptions/setOptionsLowReserve": {
    code: "setOptionsLowReserve",
    sentence: "Adding a signer would put the account below the minimum reserve.",
    hint: "Fund the account before adding signers.",
  },
  "setOptions/setOptionsTooManySigners": {
    code: "setOptionsTooManySigners",
    sentence: "The account already has the maximum number of signers.",
    hint: "Remove an existing signer before adding a new one.",
  },
  "setOptions/setOptionsBadFlags": {
    code: "setOptionsBadFlags",
    sentence: "The flags combination is invalid.",
    hint: "Review the flag values; some combinations are disallowed.",
  },
  "setOptions/setOptionsInvalidInflation": {
    code: "setOptionsInvalidInflation",
    sentence: "The inflation destination account does not exist.",
    hint: "Verify the inflation destination key.",
  },
  "setOptions/setOptionsCantChange": {
    code: "setOptionsCantChange",
    sentence: "Cannot change these options because the account is flagged as immutable.",
    hint: "The account has auth_immutable set; options cannot be changed.",
  },
  "setOptions/setOptionsUnknownFlag": {
    code: "setOptionsUnknownFlag",
    sentence: "An unknown flag bit was specified.",
    hint: "Only use defined flag values.",
  },
  "setOptions/setOptionsThresholdOutOfRange": {
    code: "setOptionsThresholdOutOfRange",
    sentence: "A threshold value is outside the valid range (0–255).",
    hint: "Keep threshold values between 0 and 255.",
  },
  "setOptions/setOptionsBadSigner": {
    code: "setOptionsBadSigner",
    sentence: "The signer key is invalid.",
    hint: "Verify the signer key type and value.",
  },
  "setOptions/setOptionsInvalidHomeDomain": {
    code: "setOptionsInvalidHomeDomain",
    sentence: "The home domain value is invalid.",
    hint: "Use a valid ASCII hostname.",
  },
  "setOptions/setOptionsAuthRevocableRequired": {
    code: "setOptionsAuthRevocableRequired",
    sentence: "Enabling clawback requires auth_revocable to be set first.",
    hint: "Set auth_revocable before enabling clawback.",
  },

  // accountMerge
  "accountMerge/accountMergeSuccess": {
    code: "accountMergeSuccess",
    sentence: "Account merge succeeded.",
    hint: "No action needed.",
  },
  "accountMerge/accountMergeMalformed": {
    code: "accountMergeMalformed",
    sentence: "The account merge operation is malformed.",
    hint: "Verify the destination account key.",
  },
  "accountMerge/accountMergeNoAccount": {
    code: "accountMergeNoAccount",
    sentence: "The destination account does not exist.",
    hint: "Create the destination account before merging.",
  },
  "accountMerge/accountMergeImmutableSet": {
    code: "accountMergeImmutableSet",
    sentence: "The source account is flagged as immutable and cannot be merged.",
    hint: "The auth_immutable flag prevents merging.",
  },
  "accountMerge/accountMergeHasSubEntries": {
    code: "accountMergeHasSubEntries",
    sentence: "The account has open subentries (trustlines, offers, data) and cannot be merged.",
    hint: "Remove all trustlines, offers, and data entries before merging.",
  },
  "accountMerge/accountMergeSeqnumTooFar": {
    code: "accountMergeSeqnumTooFar",
    sentence: "The sequence number is too far ahead for a merge.",
    hint: "The destination account would need an impossibly high sequence number after merge.",
  },
  "accountMerge/accountMergeDestFull": {
    code: "accountMergeDestFull",
    sentence: "The destination account cannot receive more XLM without exceeding its maximum balance.",
    hint: "Move funds out of the destination account first.",
  },
  "accountMerge/accountMergeIsSponsor": {
    code: "accountMergeIsSponsor",
    sentence: "The account is a sponsor and cannot be merged.",
    hint: "Transfer or end all sponsorships before merging.",
  },

  // manageData
  "manageData/manageDataSuccess": {
    code: "manageDataSuccess",
    sentence: "Manage data succeeded.",
    hint: "No action needed.",
  },
  "manageData/manageDataNotSupportedYet": {
    code: "manageDataNotSupportedYet",
    sentence: "Manage data is not supported by the current ledger version.",
    hint: "Check the network protocol version.",
  },
  "manageData/manageDataNameNotFound": {
    code: "manageDataNameNotFound",
    sentence: "The data entry to delete was not found.",
    hint: "Verify the data entry name exists on the account.",
  },
  "manageData/manageDataLowReserve": {
    code: "manageDataLowReserve",
    sentence: "Adding this data entry would put the account below the minimum reserve.",
    hint: "Fund the account with more XLM.",
  },
  "manageData/manageDataInvalidName": {
    code: "manageDataInvalidName",
    sentence: "The data entry name is invalid.",
    hint: "Use a name of 1–64 characters with valid ASCII bytes.",
  },

  // bumpSequence
  "bumpSequence/bumpSequenceSuccess": {
    code: "bumpSequenceSuccess",
    sentence: "Bump sequence succeeded.",
    hint: "No action needed.",
  },
  "bumpSequence/bumpSequenceBadSeq": {
    code: "bumpSequenceBadSeq",
    sentence: "The bump-to sequence number is not valid.",
    hint: "The target must be higher than the current sequence.",
  },

  // claimClaimableBalance
  "claimClaimableBalance/claimClaimableBalanceSuccess": {
    code: "claimClaimableBalanceSuccess",
    sentence: "Claimable balance claim succeeded.",
    hint: "No action needed.",
  },
  "claimClaimableBalance/claimClaimableBalanceDoesNotExist": {
    code: "claimClaimableBalanceDoesNotExist",
    sentence: "The claimable balance does not exist.",
    hint: "Verify the balance ID; it may already have been claimed.",
  },
  "claimClaimableBalance/claimClaimableBalanceCannotClaim": {
    code: "claimClaimableBalanceCannotClaim",
    sentence: "This account cannot claim this balance (claimant conditions not met).",
    hint: "Check the claimant conditions (time bounds, etc.).",
  },
  "claimClaimableBalance/claimClaimableBalanceLineFull": {
    code: "claimClaimableBalanceLineFull",
    sentence: "The trustline for this asset is full.",
    hint: "Increase the trustline limit.",
  },
  "claimClaimableBalance/claimClaimableBalanceNoTrust": {
    code: "claimClaimableBalanceNoTrust",
    sentence: "No trustline for the asset in the balance.",
    hint: "Add a trustline before claiming.",
  },
  "claimClaimableBalance/claimClaimableBalanceNotAuthorized": {
    code: "claimClaimableBalanceNotAuthorized",
    sentence: "The account is not authorised to receive this asset.",
    hint: "Contact the asset issuer for authorisation.",
  },

  // invokeHostFunction
  "invokeHostFunction/invokeHostFunctionSuccess": {
    code: "invokeHostFunctionSuccess",
    sentence: "Smart contract invocation succeeded.",
    hint: "No action needed.",
  },
  "invokeHostFunction/invokeHostFunctionMalformed": {
    code: "invokeHostFunctionMalformed",
    sentence: "The invokeHostFunction operation is malformed.",
    hint: "Verify the contract address, function name, arguments, and auth entries.",
  },
  "invokeHostFunction/invokeHostFunctionTrapped": {
    code: "invokeHostFunctionTrapped",
    sentence: "The contract execution trapped (panicked or hit an error).",
    hint: "Check diagnostic events for the contract error code and inspect the contract logic.",
  },
  "invokeHostFunction/invokeHostFunctionResourceLimitExceeded": {
    code: "invokeHostFunctionResourceLimitExceeded",
    sentence: "The contract exceeded its resource limits (CPU instructions, memory, or ledger I/O).",
    hint: "Simulate the transaction first and set resource limits high enough.",
  },
  "invokeHostFunction/invokeHostFunctionEntryArchived": {
    code: "invokeHostFunctionEntryArchived",
    sentence: "A contract or ledger entry referenced by the contract has been archived.",
    hint: "Restore the archived entry with a restoreFootprint operation before retrying.",
  },
  "invokeHostFunction/invokeHostFunctionInsufficientRefundableFee": {
    code: "invokeHostFunctionInsufficientRefundableFee",
    sentence: "The refundable fee for the Soroban operation is too low.",
    hint: "Increase the resource fee in the Soroban transaction data.",
  },
};

/**
 * Look up a transaction-level code.
 * Returns "no explanation known" for unknown codes.
 */
export function lookupTxCode(codeName: string): CodeEntry {
  return (
    TX_CODES[codeName] ?? {
      code: codeName,
      sentence: `no explanation known for transaction code "${codeName}".`,
      hint: "Check the Stellar developer documentation for this error.",
    }
  );
}

/**
 * Look up an operation-level code given the operation type name and code name.
 * Returns "no explanation known" for unknown codes.
 */
export function lookupOpCode(opType: string, codeName: string): CodeEntry {
  const key = `${opType}/${codeName}`;
  return (
    OP_CODES[key] ?? {
      code: codeName,
      sentence: `no explanation known for ${opType} code "${codeName}".`,
      hint: "Check the Stellar developer documentation for this error.",
    }
  );
}
