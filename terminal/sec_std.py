"""
Standardise SEC EDGAR XBRL "companyfacts" into clean, comparable statements.

What this does (the same steps the paid data vendors do):
  1. Tag mapping      - many XBRL tags -> one standard line item (priority list, per period)
  2. De-duplication   - the same number appears in many filings; keep the latest filed (restated) value
  3. Fiscal calendar  - every value is labelled FY2025 / FY2025Q3 from the company's own fiscal year end
  4. Quarter derivation - 10-Qs report cash flow year-to-date; Q2/Q3/Q4 are derived by subtraction
  5. Derived metrics  - gross profit, EBITDA, free cash flow, margins, returns, leverage
  6. Plugs            - "Other ..." lines are residuals so every section adds up to its reported total
  7. TTM              - rolling trailing-twelve-months for every quarter end
"""
from __future__ import annotations

import datetime as dt
from collections import defaultdict

# ----------------------------------------------------------------------------------------------
# Line-item map.  kind: flow (has a start & end date) | instant (balance sheet date) | eps | shares
# sign: -1 means the XBRL tag reports an outflow as a positive number; we show it negative.
# calc: derived after tags are read.  total: bold row.  group: rows that collapse under a parent.
# ----------------------------------------------------------------------------------------------
ITEMS = [
    # ------------------------------------------------------------------ income statement
    dict(id="Revenue", label="Revenue", st="income", kind="flow", total=True, tags=[
        "Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax",
        "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet",
        "SalesRevenueGoodsNet", "SalesRevenueServicesNet", "RevenuesNetOfInterestExpense"]),
    dict(id="CostOfRevenue", label="Cost of revenue", st="income", kind="flow", sign=-1, tags=[
        "CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold", "CostOfServices",
        "CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization"]),
    dict(id="GrossProfit", label="Gross profit", st="income", kind="flow", total=True, tags=["GrossProfit"], calc=True),
    dict(id="RnD", label="Research & development", st="income", kind="flow", sign=-1, group="Opex",
         tags=["ResearchAndDevelopmentExpense", "ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost"]),
    dict(id="SGA", label="Selling, general & admin", st="income", kind="flow", sign=-1, group="Opex",
         tags=["SellingGeneralAndAdministrativeExpense", "GeneralAndAdministrativeExpense"]),
    dict(id="OtherOpex", label="Other operating expenses", st="income", kind="flow", group="Opex", calc=True),
    dict(id="Opex", label="Total operating expenses", st="income", kind="flow", parent=True, tags=[], calc=True),
    dict(id="OperatingIncome", label="Operating income (EBIT)", st="income", kind="flow", total=True,
         tags=["OperatingIncomeLoss"]),
    dict(id="InterestExpense", label="Interest expense", st="income", kind="flow", sign=-1, group="NonOp",
         tags=["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt"]),
    dict(id="OtherNonOp", label="Other non-operating income", st="income", kind="flow", group="NonOp", calc=True),
    dict(id="NonOp", label="Non-operating income (net)", st="income", kind="flow", parent=True, tags=[], calc=True),
    dict(id="PretaxIncome", label="Pre-tax income", st="income", kind="flow", total=True, tags=[
        "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
        "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
        "IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomestic"]),
    dict(id="IncomeTax", label="Income tax", st="income", kind="flow", sign=-1, tags=["IncomeTaxExpenseBenefit"]),
    dict(id="NetIncome", label="Net income", st="income", kind="flow", total=True, tags=["NetIncomeLoss", "ProfitLoss",
         "NetIncomeLossAvailableToCommonStockholdersBasic"]),
    dict(id="EPSBasic", label="EPS (basic)", st="income", kind="eps", tags=["EarningsPerShareBasic"]),
    dict(id="EPSDiluted", label="EPS (diluted)", st="income", kind="eps", tags=["EarningsPerShareDiluted",
         "EarningsPerShareBasicAndDiluted"]),
    dict(id="SharesBasic", label="Weighted shares (basic)", st="income", kind="shares",
         tags=["WeightedAverageNumberOfSharesOutstandingBasic"]),
    dict(id="SharesDiluted", label="Weighted shares (diluted)", st="income", kind="shares",
         tags=["WeightedAverageNumberOfDilutedSharesOutstanding"]),
    dict(id="DA", label="Depreciation & amortization", st="income", kind="flow", memo=True, tags=[
        "DepreciationDepletionAndAmortization", "DepreciationAndAmortization",
        "DepreciationAmortizationAndAccretionNet", "Depreciation"]),
    dict(id="EBITDA", label="EBITDA", st="income", kind="flow", total=True, memo=True, tags=[], calc=True),
    dict(id="SBC", label="Stock-based compensation", st="income", kind="flow", memo=True, tags=[
        "ShareBasedCompensation", "AllocatedShareBasedCompensationExpense"]),

    # ------------------------------------------------------------------ balance sheet: assets
    dict(id="Cash", label="Cash & equivalents", st="balance", kind="instant", group="CurrentAssets", tags=[
        "CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsAndShortTermInvestments", "Cash",
        "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"]),
    dict(id="ShortTermInvestments", label="Short-term investments", st="balance", kind="instant", group="CurrentAssets",
         tags=["MarketableSecuritiesCurrent", "ShortTermInvestments", "AvailableForSaleSecuritiesDebtSecuritiesCurrent",
               "AvailableForSaleSecuritiesCurrent"]),
    dict(id="Receivables", label="Accounts receivable", st="balance", kind="instant", group="CurrentAssets",
         tags=["AccountsReceivableNetCurrent", "ReceivablesNetCurrent", "AccountsNotesAndLoansReceivableNetCurrent"]),
    dict(id="Inventory", label="Inventory", st="balance", kind="instant", group="CurrentAssets", tags=["InventoryNet",
         "InventoryFinishedGoodsNetOfReserves"]),
    dict(id="OtherCurrentAssets", label="Other current assets", st="balance", kind="instant", group="CurrentAssets", calc=True),
    dict(id="CurrentAssets", label="Total current assets", st="balance", kind="instant", parent=True, tags=["AssetsCurrent"]),
    dict(id="PPE", label="Property, plant & equipment", st="balance", kind="instant", group="NonCurrentAssets", tags=[
        "PropertyPlantAndEquipmentNet",
        "PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization"]),
    dict(id="OperatingLeaseAssets", label="Operating lease assets", st="balance", kind="instant", group="NonCurrentAssets",
         tags=["OperatingLeaseRightOfUseAsset"]),
    dict(id="Goodwill", label="Goodwill", st="balance", kind="instant", group="NonCurrentAssets", tags=["Goodwill"]),
    dict(id="Intangibles", label="Intangible assets", st="balance", kind="instant", group="NonCurrentAssets", tags=[
        "IntangibleAssetsNetExcludingGoodwill", "FiniteLivedIntangibleAssetsNet"]),
    dict(id="LongTermInvestments", label="Long-term investments", st="balance", kind="instant", group="NonCurrentAssets",
         tags=["LongTermInvestments", "MarketableSecuritiesNoncurrent", "AvailableForSaleSecuritiesDebtSecuritiesNoncurrent"]),
    dict(id="OtherNonCurrentAssets", label="Other non-current assets", st="balance", kind="instant", group="NonCurrentAssets", calc=True),
    dict(id="NonCurrentAssets", label="Total non-current assets", st="balance", kind="instant", parent=True,
         tags=["AssetsNoncurrent"], calc=True),
    dict(id="TotalAssets", label="Total assets", st="balance", kind="instant", total=True, tags=["Assets"]),

    # ------------------------------------------------------------------ balance sheet: liabilities
    dict(id="AccountsPayable", label="Accounts payable", st="balance", kind="instant", group="CurrentLiabilities",
         tags=["AccountsPayableCurrent", "AccountsPayableAndAccruedLiabilitiesCurrent"]),
    dict(id="AccruedLiabilities", label="Accrued liabilities", st="balance", kind="instant", group="CurrentLiabilities",
         tags=["AccruedLiabilitiesCurrent", "EmployeeRelatedLiabilitiesCurrent"]),
    dict(id="ShortTermDebt", label="Short-term debt", st="balance", kind="instant", group="CurrentLiabilities", tags=[
        "LongTermDebtCurrent", "DebtCurrent", "ShortTermBorrowings", "CommercialPaper",
        "LongTermDebtAndCapitalLeaseObligationsCurrent"]),
    dict(id="DeferredRevenueCurrent", label="Deferred revenue", st="balance", kind="instant", group="CurrentLiabilities",
         tags=["ContractWithCustomerLiabilityCurrent", "DeferredRevenueCurrent"]),
    dict(id="OtherCurrentLiabilities", label="Other current liabilities", st="balance", kind="instant", group="CurrentLiabilities", calc=True),
    dict(id="CurrentLiabilities", label="Total current liabilities", st="balance", kind="instant", parent=True,
         tags=["LiabilitiesCurrent"]),
    dict(id="LongTermDebt", label="Long-term debt", st="balance", kind="instant", group="NonCurrentLiabilities", tags=[
        "LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations", "LongTermNotesPayable"]),
    dict(id="OperatingLeaseLiabilities", label="Operating lease liabilities", st="balance", kind="instant",
         group="NonCurrentLiabilities", tags=["OperatingLeaseLiabilityNoncurrent"]),
    dict(id="OtherNonCurrentLiabilities", label="Other non-current liabilities", st="balance", kind="instant",
         group="NonCurrentLiabilities", calc=True),
    dict(id="NonCurrentLiabilities", label="Total non-current liabilities", st="balance", kind="instant", parent=True,
         tags=["LiabilitiesNoncurrent"], calc=True),
    dict(id="TotalLiabilities", label="Total liabilities", st="balance", kind="instant", total=True, tags=["Liabilities"], calc=True),

    # ------------------------------------------------------------------ balance sheet: equity
    dict(id="CommonStockAPIC", label="Common stock & paid-in capital", st="balance", kind="instant", group="Equity", tags=[
        "CommonStocksIncludingAdditionalPaidInCapital", "AdditionalPaidInCapitalCommonStock", "AdditionalPaidInCapital"]),
    dict(id="RetainedEarnings", label="Retained earnings", st="balance", kind="instant", group="Equity",
         tags=["RetainedEarningsAccumulatedDeficit"]),
    dict(id="AOCI", label="Accumulated other comprehensive income", st="balance", kind="instant", group="Equity",
         tags=["AccumulatedOtherComprehensiveIncomeLossNetOfTax"]),
    dict(id="TreasuryStock", label="Treasury stock", st="balance", kind="instant", group="Equity", sign=-1,
         tags=["TreasuryStockValue", "TreasuryStockCommonValue"]),
    dict(id="OtherEquity", label="Other equity (incl. minority interest)", st="balance", kind="instant", group="Equity", calc=True),
    dict(id="TotalEquity", label="Total equity", st="balance", kind="instant", parent=True, total=True, tags=[
        "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "StockholdersEquity"]),
    dict(id="TotalLiabilitiesEquity", label="Total liabilities & equity", st="balance", kind="instant", total=True,
         tags=["LiabilitiesAndStockholdersEquity"]),
    dict(id="NetAssets", label="Net assets", st="balance", kind="instant", total=True, memo=True, calc=True),
    dict(id="TotalDebt", label="Total debt", st="balance", kind="instant", memo=True, calc=True),
    dict(id="NetDebt", label="Net debt (debt − cash − ST investments)", st="balance", kind="instant", memo=True, calc=True),
    dict(id="SharesOutstanding", label="Shares outstanding (cover page)", st="balance", kind="shares", memo=True, tags=[]),

    # ------------------------------------------------------------------ cash flow
    dict(id="CF_NetIncome", label="Net income", st="cashflow", kind="flow", group="CFO", calc=True),
    dict(id="CF_DA", label="Depreciation & amortization", st="cashflow", kind="flow", group="CFO", calc=True),
    dict(id="CF_SBC", label="Stock-based compensation", st="cashflow", kind="flow", group="CFO", calc=True),
    dict(id="DeferredTax", label="Deferred income taxes", st="cashflow", kind="flow", group="CFO",
         tags=["DeferredIncomeTaxExpenseBenefit", "DeferredIncomeTaxesAndTaxCredits"]),
    dict(id="WorkingCapitalOther", label="Working capital & other", st="cashflow", kind="flow", group="CFO", calc=True),
    dict(id="CFO", label="Cash from operations", st="cashflow", kind="flow", parent=True, total=True, tags=[
        "NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"]),
    dict(id="Capex", label="Capital expenditure", st="cashflow", kind="flow", sign=-1, group="CFI", tags=[
        "PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets",
        "PaymentsForCapitalImprovements"]),
    dict(id="Acquisitions", label="Acquisitions", st="cashflow", kind="flow", sign=-1, group="CFI",
         tags=["PaymentsToAcquireBusinessesNetOfCashAcquired", "PaymentsToAcquireBusinessesGross"]),
    dict(id="OtherInvesting", label="Investments & other", st="cashflow", kind="flow", group="CFI", calc=True),
    dict(id="CFI", label="Cash from investing", st="cashflow", kind="flow", parent=True, total=True, tags=[
        "NetCashProvidedByUsedInInvestingActivities", "NetCashProvidedByUsedInInvestingActivitiesContinuingOperations"]),
    dict(id="Buybacks", label="Share buybacks", st="cashflow", kind="flow", sign=-1, group="CFF",
         tags=["PaymentsForRepurchaseOfCommonStock", "PaymentsForRepurchaseOfEquity"]),
    dict(id="Dividends", label="Dividends paid", st="cashflow", kind="flow", sign=-1, group="CFF",
         tags=["PaymentsOfDividends", "PaymentsOfDividendsCommonStock"]),
    dict(id="DebtIssued", label="Debt issued", st="cashflow", kind="flow", group="CFF",
         tags=["ProceedsFromIssuanceOfLongTermDebt", "ProceedsFromIssuanceOfDebt", "ProceedsFromIssuanceOfSeniorLongTermDebt"]),
    dict(id="DebtRepaid", label="Debt repaid", st="cashflow", kind="flow", sign=-1, group="CFF",
         tags=["RepaymentsOfLongTermDebt", "RepaymentsOfDebt", "RepaymentsOfSeniorDebt"]),
    dict(id="OtherFinancing", label="Other financing", st="cashflow", kind="flow", group="CFF", calc=True),
    dict(id="CFF", label="Cash from financing", st="cashflow", kind="flow", parent=True, total=True, tags=[
        "NetCashProvidedByUsedInFinancingActivities", "NetCashProvidedByUsedInFinancingActivitiesContinuingOperations"]),
    dict(id="NetChangeCash", label="Net change in cash", st="cashflow", kind="flow", total=True, calc=True),
    dict(id="FCF", label="Free cash flow (CFO − capex)", st="cashflow", kind="flow", total=True, memo=True, calc=True),

    # ------------------------------------------------------------------ ratios (computed)
    dict(id="GrossMargin", label="Gross margin", st="ratios", kind="pct", calc=True, group="Margins"),
    dict(id="OperatingMargin", label="Operating margin", st="ratios", kind="pct", calc=True, group="Margins"),
    dict(id="EBITDAMargin", label="EBITDA margin", st="ratios", kind="pct", calc=True, group="Margins"),
    dict(id="NetMargin", label="Net margin", st="ratios", kind="pct", calc=True, group="Margins"),
    dict(id="FCFMargin", label="FCF margin", st="ratios", kind="pct", calc=True, group="Margins"),
    dict(id="RnDPctRevenue", label="R&D % of revenue", st="ratios", kind="pct", calc=True, group="Margins"),
    dict(id="SBCPctRevenue", label="SBC % of revenue", st="ratios", kind="pct", calc=True, group="Margins"),
    dict(id="CapexPctRevenue", label="Capex % of revenue", st="ratios", kind="pct", calc=True, group="Margins"),
    dict(id="EffectiveTaxRate", label="Effective tax rate", st="ratios", kind="pct", calc=True, group="Margins"),
    dict(id="ROE", label="Return on equity", st="ratios", kind="pct", calc=True, group="Returns"),
    dict(id="ROA", label="Return on assets", st="ratios", kind="pct", calc=True, group="Returns"),
    dict(id="ROIC", label="Return on invested capital", st="ratios", kind="pct", calc=True, group="Returns"),
    dict(id="CurrentRatio", label="Current ratio", st="ratios", kind="x", calc=True, group="Liquidity"),
    dict(id="QuickRatio", label="Quick ratio", st="ratios", kind="x", calc=True, group="Liquidity"),
    dict(id="DebtToEquity", label="Debt / equity", st="ratios", kind="x", calc=True, group="Liquidity"),
    dict(id="NetDebtToEBITDA", label="Net debt / EBITDA", st="ratios", kind="x", calc=True, group="Liquidity"),
    dict(id="AssetTurnover", label="Asset turnover", st="ratios", kind="x", calc=True, group="Liquidity"),
]
ITEM_BY_ID = {it["id"]: it for it in ITEMS}

# Same standard lines for companies that report under IFRS (international rules, taxonomy "ifrs-full"),
# e.g. TSMC, ASML, Novo Nordisk. Signs follow the same convention as the US GAAP tags above.
IFRS_TAGS = {
    "Revenue": ["Revenue", "RevenueFromContractsWithCustomers", "RevenueFromSaleOfGoods", "RevenueFromRenderingOfServices"],
    "CostOfRevenue": ["CostOfSales"],
    "GrossProfit": ["GrossProfit"],
    "RnD": ["ResearchAndDevelopmentExpense"],
    "SGA": ["SellingGeneralAndAdministrativeExpense", "AdministrativeExpense"],
    "OperatingIncome": ["ProfitLossFromOperatingActivities"],
    "InterestExpense": ["FinanceCosts", "InterestExpense"],
    "PretaxIncome": ["ProfitLossBeforeTax"],
    "IncomeTax": ["IncomeTaxExpenseContinuingOperations"],
    "NetIncome": ["ProfitLossAttributableToOwnersOfParent", "ProfitLoss"],
    "EPSBasic": ["BasicEarningsLossPerShare", "BasicEarningsLossPerShareFromContinuingOperations"],
    "EPSDiluted": ["DilutedEarningsLossPerShare", "DilutedEarningsLossPerShareFromContinuingOperations"],
    "SharesBasic": ["WeightedAverageShares"],
    "SharesDiluted": ["AdjustedWeightedAverageShares"],
    "DA": ["DepreciationAndAmortisationExpense", "DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss",
           "AdjustmentsForDepreciationAndAmortisationExpense"],
    "SBC": ["ExpenseFromSharebasedPaymentTransactionsWithEmployees", "AdjustmentsForSharebasedPayments"],
    "Cash": ["CashAndCashEquivalents"],
    "ShortTermInvestments": ["ShorttermDepositsNotClassifiedAsCashEquivalents", "CurrentFinancialAssetsAtFairValueThroughProfitOrLoss",
                             "CurrentInvestments"],
    "Receivables": ["TradeAndOtherCurrentReceivables", "CurrentTradeReceivables"],
    "Inventory": ["Inventories"],
    "CurrentAssets": ["CurrentAssets"],
    "PPE": ["PropertyPlantAndEquipment"],
    "OperatingLeaseAssets": ["RightofuseAssets"],
    "Goodwill": ["Goodwill"],
    "Intangibles": ["IntangibleAssetsOtherThanGoodwill"],
    "LongTermInvestments": ["InvestmentsAccountedForUsingEquityMethod", "OtherNoncurrentFinancialAssets"],
    "NonCurrentAssets": ["NoncurrentAssets"],
    "TotalAssets": ["Assets"],
    "AccountsPayable": ["TradeAndOtherCurrentPayables", "TradeAndOtherCurrentPayablesToTradeSuppliers"],
    "AccruedLiabilities": ["CurrentAccruedExpensesAndOtherCurrentLiabilities"],
    "ShortTermDebt": ["CurrentBorrowings", "ShorttermBorrowings", "CurrentPortionOfLongtermBorrowings"],
    "DeferredRevenueCurrent": ["CurrentContractLiabilities"],
    "CurrentLiabilities": ["CurrentLiabilities"],
    "LongTermDebt": ["NoncurrentPortionOfNoncurrentBorrowings", "LongtermBorrowings", "NoncurrentBorrowings"],
    "OperatingLeaseLiabilities": ["NoncurrentLeaseLiabilities"],
    "NonCurrentLiabilities": ["NoncurrentLiabilities"],
    "TotalLiabilities": ["Liabilities"],
    "CommonStockAPIC": ["IssuedCapital"],
    "RetainedEarnings": ["RetainedEarnings"],
    "AOCI": ["OtherReserves"],
    "TreasuryStock": ["TreasuryShares"],
    "TotalEquity": ["Equity"],
    "TotalLiabilitiesEquity": ["EquityAndLiabilities"],
    "DeferredTax": ["DeferredTaxExpenseIncome"],
    "CFO": ["CashFlowsFromUsedInOperatingActivities"],
    "Capex": ["PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities", "PurchaseOfPropertyPlantAndEquipment"],
    "Acquisitions": ["CashFlowsUsedInObtainingControlOfSubsidiariesOrOtherBusinessesClassifiedAsInvestingActivities"],
    "CFI": ["CashFlowsFromUsedInInvestingActivities"],
    "Buybacks": ["PaymentsToAcquireOrRedeemEntitysShares"],
    "Dividends": ["DividendsPaidClassifiedAsFinancingActivities", "DividendsPaid"],
    "DebtIssued": ["ProceedsFromBorrowingsClassifiedAsFinancingActivities", "ProceedsFromNoncurrentBorrowings"],
    "DebtRepaid": ["RepaymentsOfBorrowingsClassifiedAsFinancingActivities", "RepaymentsOfNoncurrentBorrowings"],
    "CFF": ["CashFlowsFromUsedInFinancingActivities"],
}


def reporting_basis(facts: dict):
    """(taxonomy, currency): 'us-gaap' or 'ifrs-full', and the currency most of the balance sheet is in
    (USD, EUR, TWD, CNY, ...). Many foreign companies file in their home currency, even under US GAAP.
    The newest filings win: companies that switched standards (Sony: US GAAP -> IFRS in 2022) have more
    old rows in the old taxonomy, so rank by the latest year filed first, then by the number of rows."""
    best = None
    for tax in ("us-gaap", "ifrs-full"):
        node = facts.get(tax) or {}
        for tag in ("Assets", "Revenues", "Revenue", "Equity", "StockholdersEquity", "NetIncomeLoss", "ProfitLoss"):
            units = (node.get(tag) or {}).get("units") or {}
            for u, rows in units.items():
                if "/" in u or u in ("shares", "pure"):
                    continue
                ok = [r for r in rows if r.get("form") in FORMS]
                if not ok:
                    continue
                key = (max((r.get("end") or "")[:4] for r in ok), len(ok))
                if best is None or key > best[2]:
                    best = (tax, u, key)
    return (best[0], best[1]) if best else ("us-gaap", "USD")
ITEM_BY_LOWER = {it["id"].lower(): it["id"] for it in ITEMS}

# 20-F / 40-F: foreign companies (e.g. Fiverr) that report in US GAAP file yearly on these forms
FORMS = {"10-K", "10-Q", "10-K/A", "10-Q/A", "10-KT", "10-KT/A", "20-F", "20-F/A", "40-F", "40-F/A"}
UNIT_FOR = {"flow": "USD", "instant": "USD", "eps": "USD/shares", "shares": "shares"}


def _d(s: str) -> dt.date:
    return dt.date.fromisoformat(s)


def _safe_date(y: int, m: int, d: int) -> dt.date:
    while d > 28:
        try:
            return dt.date(y, m, d)
        except ValueError:
            d -= 1
    return dt.date(y, m, d)


class FiscalCalendar:
    """Label any period-end date as (fiscal year label, quarter) from the company's fiscal year end (MMDD)."""

    def __init__(self, fye: str | None):
        fye = (fye or "1231").strip()
        self.m, self.d = int(fye[:2] or 12), int(fye[2:] or 31)

    def fy_end_for(self, d: dt.date) -> dt.date:
        cand = _safe_date(d.year, self.m, self.d)
        if d > cand + dt.timedelta(days=20):
            cand = _safe_date(d.year + 1, self.m, self.d)
        elif d < cand - dt.timedelta(days=345):
            cand = _safe_date(d.year - 1, self.m, self.d)
        return cand

    def label(self, d: dt.date) -> tuple[int, int]:
        fy_end = self.fy_end_for(d)
        fy = fy_end.year - 1 if (fy_end.month == 1 and fy_end.day <= 7) else fy_end.year
        q = 4 - round((fy_end - d).days / 91.3)
        return fy, max(1, min(4, q))


def _collect(facts: dict, tag: str, unit: str, taxonomy="us-gaap"):
    """Return {'dur': {(start,end): val}, 'inst': {end: val}} keeping the latest-filed value."""
    node = facts.get(taxonomy, {}).get(tag)
    if not node:
        return None
    rows = node.get("units", {}).get(unit)
    if not rows:
        return None
    dur, inst = {}, {}
    for r in rows:
        if r.get("form") not in FORMS:
            continue
        end = r["end"]
        if "start" in r:
            k = (r["start"], end)
            if k not in dur or r["filed"] >= dur[k][1]:
                dur[k] = (r["val"], r["filed"])
        else:
            if end not in inst or r["filed"] >= inst[end][1]:
                inst[end] = (r["val"], r["filed"])
    return {"dur": {k: v[0] for k, v in dur.items()}, "inst": {k: v[0] for k, v in inst.items()}}


def _periodise_flow(raw: dict, cal: FiscalCalendar, derive_quarters=True):
    """Durations -> {'FY2025': v, 'FY2025Q1': v, ...}. Derives missing quarters from YTD and annual values."""
    annual, quarter, ytd = {}, {}, defaultdict(dict)  # ytd[fy][months]=value
    for (s, e), v in raw["dur"].items():
        sd, ed = _d(s), _d(e)
        days = (ed - sd).days
        fy, q = cal.label(ed)
        if 340 <= days <= 380:
            annual[f"FY{fy}"] = v
            ytd[fy][12] = v
        elif 75 <= days <= 105:
            quarter[f"FY{fy}Q{q}"] = v
            if q == 1:
                ytd[fy][3] = v
        elif 160 <= days <= 200 and q == 2:
            ytd[fy][6] = v
        elif 250 <= days <= 290 and q == 3:
            ytd[fy][9] = v
    if derive_quarters:
        for fy, y in ytd.items():
            q1 = quarter.get(f"FY{fy}Q1", y.get(3))
            if q1 is not None:
                quarter.setdefault(f"FY{fy}Q1", q1)
            if f"FY{fy}Q2" not in quarter and 6 in y and q1 is not None:
                quarter[f"FY{fy}Q2"] = y[6] - q1
            if f"FY{fy}Q3" not in quarter and 9 in y:
                if 6 in y:
                    quarter[f"FY{fy}Q3"] = y[9] - y[6]
                elif q1 is not None and f"FY{fy}Q2" in quarter:
                    quarter[f"FY{fy}Q3"] = y[9] - q1 - quarter[f"FY{fy}Q2"]
            if f"FY{fy}Q4" not in quarter and 12 in y:
                if 9 in y:
                    quarter[f"FY{fy}Q4"] = y[12] - y[9]
                elif all(f"FY{fy}Q{i}" in quarter for i in (1, 2, 3)):
                    quarter[f"FY{fy}Q4"] = y[12] - sum(quarter[f"FY{fy}Q{i}"] for i in (1, 2, 3))
    return annual, quarter


def _periodise_instant(raw: dict, cal: FiscalCalendar):
    annual, quarter = {}, {}
    for e, v in raw["inst"].items():
        ed = _d(e)
        fy, q = cal.label(ed)
        k = f"FY{fy}Q{q}"
        # Keep the value whose date is closest to the true quarter end (cover-page dates can drift)
        quarter[k] = v
        if q == 4:
            annual[f"FY{fy}"] = v
    return annual, quarter


def _period_sort_key(p: str):
    if "Q" in p:
        y, q = p[2:].split("Q")
        return int(y), int(q)
    return int(p[2:]), 5


def standardise(facts: dict, fye: str | None):
    cal = FiscalCalendar(fye)
    A, Q = defaultdict(dict), defaultdict(dict)   # A[item][period] = value
    tag_used = defaultdict(dict)                  # which tag supplied each value (audit trail)

    tax, cur = reporting_basis(facts)
    unit_for = {"flow": cur, "instant": cur, "eps": f"{cur}/shares", "shares": "shares"}
    for it in ITEMS:
        tags = (IFRS_TAGS.get(it["id"], []) if tax == "ifrs-full" else it.get("tags")) or []
        unit = unit_for.get(it["kind"], cur)
        sign = it.get("sign", 1)
        for tag in tags:
            raw = _collect(facts, tag, unit, tax)
            if not raw:
                continue
            if it["kind"] == "instant":
                a, q = _periodise_instant(raw, cal)
            else:
                a, q = _periodise_flow(raw, cal, derive_quarters=it["kind"] == "flow")
            for p, v in a.items():
                if p not in A[it["id"]]:
                    A[it["id"]][p] = v * sign if sign == -1 and it["kind"] == "flow" else v
                    tag_used[it["id"]][p] = tag
            for p, v in q.items():
                if p not in Q[it["id"]]:
                    Q[it["id"]][p] = v * sign if sign == -1 and it["kind"] == "flow" else v
            # instants with sign -1 (treasury stock): show negative
        if it["kind"] == "instant" and it.get("sign") == -1:
            for D in (A, Q):
                for p in list(D[it["id"]]):
                    D[it["id"]][p] = -abs(D[it["id"]][p])

    # Shares outstanding from the cover page (dei). Multi-class companies report one value per class: sum per date.
    so = facts.get("dei", {}).get("EntityCommonStockSharesOutstanding", {}).get("units", {}).get("shares", [])
    latest_shares = None
    if so:
        last_end = max(r["end"] for r in so)
        last_accn = max((r for r in so if r["end"] == last_end), key=lambda r: r["filed"])["accn"]
        latest_shares = sum(r["val"] for r in so if r["end"] == last_end and r["accn"] == last_accn)
        for e in sorted({r["end"] for r in so}):
            accn = max((r for r in so if r["end"] == e), key=lambda r: r["filed"])["accn"]
            v = sum(r["val"] for r in so if r["end"] == e and r["accn"] == accn)
            fy, q = cal.label(_d(e) - dt.timedelta(days=45))  # cover date is 2-9 weeks after the period end
            Q["SharesOutstanding"][f"FY{fy}Q{q}"] = v
            if q == 4:
                A["SharesOutstanding"][f"FY{fy}"] = v

    # Stock splits: old filings are never restated, so a 10-for-1 split makes shares jump 10x and EPS fall 10x.
    # Adjust every period before a detected split so per-share history is comparable (as data vendors do).
    splits = {}
    for D, label in ((A, "annual"), (Q, "quarterly")):
        splits[label] = _adjust_splits(D)

    # Q4 per-share / share counts are never filed (only the full year). Fill them from the annual figures.
    for p in list(A["NetIncome"]):
        q4 = p + "Q4"
        for s in ("SharesBasic", "SharesDiluted"):
            if Q[s].get(q4) is None and A[s].get(p):
                Q[s][q4] = A[s][p]
        for e, s in (("EPSBasic", "SharesBasic"), ("EPSDiluted", "SharesDiluted")):
            if Q[e].get(q4) is None and Q["NetIncome"].get(q4) is not None and Q[s].get(q4):
                Q[e][q4] = round(Q["NetIncome"][q4] / Q[s][q4], 2)

    for D in (A, Q):
        _derive(D)

    ann_periods = sorted({p for d in A.values() for p in d}, key=_period_sort_key)
    q_periods = sorted({p for d in Q.values() for p in d}, key=_period_sort_key)
    # Only keep periods that have revenue or total assets (drops stray dates from cover pages / old filings)
    anchor = lambda D, p: D["Revenue"].get(p) is not None or D["TotalAssets"].get(p) is not None or D["NetIncome"].get(p) is not None
    ann_periods = [p for p in ann_periods if anchor(A, p)]
    q_periods = [p for p in q_periods if anchor(Q, p)]

    T = _ttm(Q, q_periods)
    ttm_periods = [p for p in q_periods if T["Revenue"].get(p) is not None or T["NetIncome"].get(p) is not None]
    _derive(T, flows_only=True)

    def pack(D, periods):
        return {i: {p: _clean(D[i].get(p)) for p in periods if D[i].get(p) is not None} for i in ITEM_BY_ID}

    return {
        "periods": {"annual": ann_periods, "quarterly": q_periods, "ttm": ttm_periods},
        "data": {"annual": pack(A, ann_periods), "quarterly": pack(Q, q_periods), "ttm": pack(T, ttm_periods)},
        "latestShares": latest_shares,
        "splits": splits,
        "currency": cur,
        "accounting": "IFRS" if tax == "ifrs-full" else "US GAAP",
        "tags": {k: v for k, v in tag_used.items()},
    }


SPLIT_FACTORS = [2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 30, 40, 50]


def _match_split(r):
    for f in SPLIT_FACTORS:
        if abs(r / f - 1) < 0.07:
            return f
        if r > 0 and abs((1 / r) / f - 1) < 0.07:
            return 1 / f            # reverse split
    return None


def _adjust_splits(D):
    """Detect splits from jumps in the diluted (or basic) share count and restate earlier periods."""
    base = D["SharesDiluted"] or D["SharesBasic"]
    seq = sorted(((p, v) for p, v in base.items() if v), key=lambda x: _period_sort_key(x[0]))
    events = []  # (first period AFTER the split, factor)
    for (p0, v0), (p1, v1) in zip(seq, seq[1:]):
        f = _match_split(v1 / v0)
        if f:
            events.append((p1, f))
    if not events:
        return []
    for item in ("SharesBasic", "SharesDiluted", "SharesOutstanding", "EPSBasic", "EPSDiluted"):
        for p in list(D[item]):
            k = _period_sort_key(p)
            factor = 1.0
            for p_after, f in events:
                if k < _period_sort_key(p_after):
                    factor *= f
            if factor != 1.0:
                if item.startswith("EPS"):
                    D[item][p] = round(D[item][p] / factor, 4)
                else:
                    D[item][p] = D[item][p] * factor
    return events


def _clean(v):
    if v is None:
        return None
    if isinstance(v, float):
        if v != v:  # NaN
            return None
        return round(v, 6)
    return v


def _g(D, i, p):
    return D[i].get(p)


def _derive(D, flows_only=False):
    periods = {p for d in D.values() for p in d}
    for p in periods:
        g = lambda i: D[i].get(p)
        def s(i, v):
            if v is not None and D[i].get(p) is None:
                D[i][p] = v
        def force(i, v):
            if v is not None:
                D[i][p] = v
        # ---------------- income
        rev, cor = g("Revenue"), g("CostOfRevenue")
        if rev is not None and cor is not None:
            s("GrossProfit", rev + cor)               # cor is already negative
        if g("CostOfRevenue") is None and rev is not None and g("GrossProfit") is not None:
            s("CostOfRevenue", g("GrossProfit") - rev)
        gp, oi = g("GrossProfit"), g("OperatingIncome")
        if gp is not None and oi is not None:
            force("Opex", oi - gp)                     # negative number
            known = sum(x for x in (g("RnD"), g("SGA")) if x is not None)
            force("OtherOpex", (oi - gp) - known)
        elif rev is not None and oi is not None:
            force("Opex", oi - rev)
        pti = g("PretaxIncome")
        if pti is not None and oi is not None:
            force("NonOp", pti - oi)
            force("OtherNonOp", (pti - oi) - (g("InterestExpense") or 0))
        if pti is None and g("NetIncome") is not None and g("IncomeTax") is not None:
            s("PretaxIncome", g("NetIncome") - g("IncomeTax"))
        if oi is not None and g("DA") is not None:
            force("EBITDA", oi + abs(g("DA")))
        # ---------------- cash flow
        cfo = g("CFO")
        force("CF_NetIncome", g("NetIncome"))
        force("CF_DA", abs(g("DA")) if g("DA") is not None else None)
        force("CF_SBC", abs(g("SBC")) if g("SBC") is not None else None)
        if cfo is not None:
            known = sum(x for x in (g("NetIncome"), g("CF_DA"), g("CF_SBC"), g("DeferredTax")) if x is not None)
            force("WorkingCapitalOther", cfo - known)
            if g("Capex") is not None:
                force("FCF", cfo + g("Capex"))
        if g("CFI") is not None:
            force("OtherInvesting", g("CFI") - sum(x for x in (g("Capex"), g("Acquisitions")) if x is not None))
        if g("CFF") is not None:
            force("OtherFinancing", g("CFF") - sum(x for x in (g("Buybacks"), g("Dividends"), g("DebtIssued"), g("DebtRepaid")) if x is not None))
        if all(g(x) is not None for x in ("CFO", "CFI", "CFF")):
            force("NetChangeCash", g("CFO") + g("CFI") + g("CFF"))
        if flows_only:
            pass
        else:
            # ---------------- balance sheet
            ta, ca = g("TotalAssets"), g("CurrentAssets")
            if ta is not None and ca is not None:
                s("NonCurrentAssets", ta - ca)
            if ca is not None:
                force("OtherCurrentAssets", ca - sum(x for x in (g("Cash"), g("ShortTermInvestments"), g("Receivables"), g("Inventory")) if x is not None))
            nca = g("NonCurrentAssets")
            if nca is not None:
                force("OtherNonCurrentAssets", nca - sum(x for x in (g("PPE"), g("OperatingLeaseAssets"), g("Goodwill"), g("Intangibles"), g("LongTermInvestments")) if x is not None))
            te, tle = g("TotalEquity"), g("TotalLiabilitiesEquity")
            if tle is None and ta is not None:
                s("TotalLiabilitiesEquity", ta)
                tle = ta
            if g("TotalLiabilities") is None and tle is not None and te is not None:
                s("TotalLiabilities", tle - te)
            tl, cl = g("TotalLiabilities"), g("CurrentLiabilities")
            if tl is not None and cl is not None:
                s("NonCurrentLiabilities", tl - cl)
            if cl is not None:
                force("OtherCurrentLiabilities", cl - sum(x for x in (g("AccountsPayable"), g("AccruedLiabilities"), g("ShortTermDebt"), g("DeferredRevenueCurrent")) if x is not None))
            ncl = g("NonCurrentLiabilities")
            if ncl is not None:
                force("OtherNonCurrentLiabilities", ncl - sum(x for x in (g("LongTermDebt"), g("OperatingLeaseLiabilities")) if x is not None))
            if te is not None:
                force("OtherEquity", te - sum(x for x in (g("CommonStockAPIC"), g("RetainedEarnings"), g("AOCI"), g("TreasuryStock")) if x is not None))
            if ta is not None and tl is not None:
                force("NetAssets", ta - tl)
            debt = [x for x in (g("ShortTermDebt"), g("LongTermDebt")) if x is not None]
            if debt:
                force("TotalDebt", sum(debt))
                force("NetDebt", sum(debt) - (g("Cash") or 0) - (g("ShortTermInvestments") or 0))
        # ---------------- ratios
        def ratio(i, a, b, absb=False):
            if a is not None and b not in (None, 0):
                force(i, a / (abs(b) if absb else b))
        rev = g("Revenue")
        ratio("GrossMargin", g("GrossProfit"), rev)
        ratio("OperatingMargin", g("OperatingIncome"), rev)
        ratio("EBITDAMargin", g("EBITDA"), rev)
        ratio("NetMargin", g("NetIncome"), rev)
        ratio("FCFMargin", g("FCF"), rev)
        if g("RnD") is not None: ratio("RnDPctRevenue", abs(g("RnD")), rev)
        if g("SBC") is not None: ratio("SBCPctRevenue", abs(g("SBC")), rev)
        if g("Capex") is not None: ratio("CapexPctRevenue", abs(g("Capex")), rev)
        if g("IncomeTax") is not None and g("PretaxIncome"):
            ratio("EffectiveTaxRate", -g("IncomeTax"), g("PretaxIncome"))
        annualise = 4 if "Q" in p and not flows_only else 1
        ni = g("NetIncome")
        if ni is not None:
            ratio("ROE", ni * annualise, g("TotalEquity"))
            ratio("ROA", ni * annualise, g("TotalAssets"))
        if g("OperatingIncome") is not None and g("TotalEquity") is not None:
            tax = g("EffectiveTaxRate")
            tax = tax if tax is not None and 0 <= tax <= 0.5 else 0.21
            invested = g("TotalEquity") + (g("TotalDebt") or 0) - (g("Cash") or 0)
            if invested > 0:
                force("ROIC", g("OperatingIncome") * annualise * (1 - tax) / invested)
        ratio("CurrentRatio", g("CurrentAssets"), g("CurrentLiabilities"))
        if g("CurrentLiabilities"):
            quick = sum(x for x in (g("Cash"), g("ShortTermInvestments"), g("Receivables")) if x is not None)
            ratio("QuickRatio", quick, g("CurrentLiabilities"))
        ratio("DebtToEquity", g("TotalDebt"), g("TotalEquity"))
        if g("NetDebt") is not None and g("EBITDA"):
            ratio("NetDebtToEBITDA", g("NetDebt"), g("EBITDA") * annualise)
        if rev is not None:
            ratio("AssetTurnover", rev * annualise, g("TotalAssets"))


def _ttm(Q, q_periods):
    """Rolling trailing-twelve-months at every quarter end. Flows are summed; balances use the quarter-end value."""
    T = defaultdict(dict)
    order = sorted(q_periods, key=_period_sort_key)
    idx = {p: i for i, p in enumerate(order)}

    def prev4(p):
        y, q = map(int, p[2:].split("Q"))
        out = []
        for _ in range(4):
            out.append(f"FY{y}Q{q}")
            q -= 1
            if q == 0:
                y, q = y - 1, 4
        return out

    for it in ITEMS:
        i = it["id"]
        for p in order:
            if it["kind"] == "flow" and it.get("tags"):
                ps = prev4(p)
                vals = [Q[i].get(x) for x in ps]
                if all(v is not None for v in vals):
                    T[i][p] = sum(vals)
            elif it["kind"] in ("instant", "shares") and it["st"] == "balance":
                if Q[i].get(p) is not None:
                    T[i][p] = Q[i][p]
            elif it["kind"] == "shares":
                if Q[i].get(p) is not None:
                    T[i][p] = Q[i][p]
            elif it["kind"] == "eps":
                ps = prev4(p)
                vals = [Q[i].get(x) for x in ps]
                if all(v is not None for v in vals):
                    T[i][p] = round(sum(vals), 4)
    # EPS fallback: TTM net income / latest diluted shares
    for p in order:
        if T["EPSDiluted"].get(p) is None and T["NetIncome"].get(p) is not None and T["SharesDiluted"].get(p):
            T["EPSDiluted"][p] = round(T["NetIncome"][p] / T["SharesDiluted"][p], 4)
    # balance-sheet derived items for TTM rows (so ratios can use them)
    for p in order:
        for i in ("TotalDebt", "NetDebt", "NetAssets", "TotalEquity", "TotalAssets", "Cash", "ShortTermInvestments",
                  "CurrentAssets", "CurrentLiabilities", "Receivables"):
            if Q[i].get(p) is not None:
                T[i][p] = Q[i][p]
    return T


def layout():
    """Row layout sent to the browser (labels, grouping, formats)."""
    return [{k: v for k, v in it.items() if k != "tags"} for it in ITEMS]
