# Canadian Retirement Planner 🍁

A **free, privacy-first retirement planning tool** for Canadian families. Plan your RRSP, TFSA, non-registered accounts, CPP/OAS, rental income, and more — all in your browser.

> **🔒 Your data never leaves your browser.** No server, no sign-up, no tracking. Everything runs locally.

---

## Get the Code

### Option A: Clone with Git (recommended)
```bash
git clone https://github.com/YOUR_USERNAME/canadian-retirement-planner.git
cd canadian-retirement-planner
```

### Option B: Download ZIP from GitHub
1. Go to your repo → click the green **Code** button → **Download ZIP**
2. Unzip the file and open the folder

### Option C: Fork it
Click **Fork** on GitHub to create your own copy, then clone your fork.

---

## Quick Start

```bash
cd canadian-retirement-planner

# Option 1: Python (built-in on macOS/Linux)
python3 -m http.server 8765
# Open http://localhost:8765

# Option 2: Node.js
npx -y serve .
# Open the URL shown

# Option 3: Just open the file directly
open index.html
```

### 🌐 Host on GitHub Pages (free, public URL)

No server needed — GitHub can host it for you:

1. Push your code to GitHub (see [Version Control Guide](#version-control-guide) below)
2. Go to **Settings → Pages** in your GitHub repo
3. Under **Source**, select **Deploy from a branch**
4. Choose **main** branch, **/ (root)** folder, click **Save**
5. Your planner will be live at `https://YOUR_USERNAME.github.io/canadian-retirement-planner/`

> 🔒 Even on GitHub Pages, your data stays in your browser. The site is just static HTML/JS — no server processing.

---

## User Guide

### 📋 Step-by-Step Workflow

#### 1. Personal Info Tab (`👤 Personal`)
Enter basic information for yourself and optionally your spouse:
- **Name** — For labelling saved plans
- **Date of Birth** — Used to calculate your current age and project forward
- **Target Retirement Age** — Slider from 30 to 75 (for early or normal retirement)
- **Employment Income** — Current gross annual salary
- **Wage Growth** — Expected annual raise percentage

> 💡 Leave Person 2 blank if you don't have a spouse. The tool works for singles too.

#### 2. Registered Accounts Tab (`🏦 Registered`)
Enter your tax-sheltered accounts:

**RRSP:**
- Current balance, annual contribution, and expected return rate
- Spousal RRSP balance (RRSP you contribute to in your spouse's name)
- ☑️ "Use younger spouse's age for RRIF minimum" — reduces mandatory withdrawals after 71

**TFSA:**
- Current balance, annual contribution room, yearly contribution, and expected return rate
- TFSA withdrawals are tax-free in retirement

#### 3. Non-Registered Tab (`📈 Non-Registered`)
For taxable investment accounts:
- **Balance & ACB** — Adjusted Cost Base is your total invested amount (for capital gains tracking)
- **Return Composition** — What % of your returns come from:
  - Interest (fully taxable)
  - Eligible dividends (favorable tax treatment via gross-up + DTC)
  - Non-eligible dividends
  - Capital gains (only 50% taxable)

> 💡 The return composition affects how much tax you'll pay. A portfolio heavy in Canadian eligible dividends pays significantly less tax than one paying interest.

**Other Income Sources:**
- Pensions, consulting, annuities, part-time work, etc.
- Specify start and end years for each

#### 4. CPP/OAS Tab (`🇨🇦 CPP/OAS`)
Configure government benefits:

**CPP:**
| Start Age | Adjustment |
|-----------|-----------|
| 60 | -36% (reduced 0.6%/month × 60 months) |
| 65 | 0% (standard) |
| 70 | +42% (increased 0.7%/month × 60 months) |

- **% of Maximum**: Average Canadians receive ~60% of the maximum. Check your [My Service Canada](https://www.canada.ca/en/services/benefits/publicpensions/cpp.html) statement for your estimate.

**OAS:**
| Start Age | Adjustment |
|-----------|-----------|
| 65 | 0% (standard) |
| 70 | +36% (0.6%/month deferral bonus) |

- **Years in Canada**: Full OAS requires 40+ years of Canadian residency after age 18. Less = prorated.
- OAS is clawed back at 15% above ~$93,454 net income (2026).

#### 5. Rental Tab (`🏠 Rental`)
Add one or more rental properties:
- Gross annual rent
- Itemized expenses (property tax, insurance, repairs, management, mortgage interest, utilities, other)
- Property value and mortgage details (for equity tracking and future interest calculations)

> 💡 Net rental income = Gross rent − Total expenses. This is added to your taxable income.

#### 6. Strategy Tab (`⚙️ Strategy`)
Configure projection assumptions:
- **Province** — Determines provincial tax rates (all 13 provinces/territories supported)
- **Inflation Rate** — Adjusts spending target and expenses forward in time
- **Target Spending** — Your desired after-tax annual spending in retirement (today's dollars)
- **Pension Splitting** — Split up to 50% of eligible pension income (RRIF at 65+) with your spouse to reduce combined taxes

Click **📊 Run Projection** to see results.

#### 7. Results Tab (`📊 Results`)
The dashboard shows:

| Card | What It Means |
|------|--------------|
| **Retirement Age** | When Person 1 stops working |
| **Net Worth at Retirement** | Total investments + property equity at retirement |
| **Peak Net Worth** | Highest net worth during projection |
| **Money Lasts Until Age** | When investments run out (95+ = great!) |
| **Avg. After-Tax Income** | Mean annual after-tax income in retirement |

**Charts:**
1. **Net Worth Over Time** — Stacked area showing RRSP/RRIF, TFSA, non-reg, and property equity
2. **Income Sources** — Stacked bar showing where your money comes from each year
3. **Tax vs. After-Tax** — Donut showing tax efficiency
4. **Income vs. Spending Target** — Line chart with surplus/deficit visualization

**Year-by-Year Table** — Features sub-tabs (Household Overall, Person 1, Person 2) to see exactly how income, taxes, and withdrawals break down per individual. It also explicitly highlights OAS clawbacks in red.

### 🧠 Intelligent Tax & Withdrawal Strategies

The engine automatically applies several advanced Canadian tax strategies to maximize your after-tax income and preserve your net worth:

1. **Iterative Tax Solver (Exact Withdrawals)**
   - Unlike basic calculators that use a static "gross-up" percentage, this engine runs a micro-simulation up to 10 times for every single year of your retirement.
   - It calculates the exact tax bill (down to the dollar) based on the account type you are withdrawing from, ensuring you only withdraw *exactly* what you need. This entirely eliminates tax "leakage" and preserves your tax-free TFSA compounding.

2. **Cross-Spouse Shortfall Coverage**
   - The engine pools household resources logically. If one spouse's accounts run dry, the engine automatically pivots and asks the other spouse to cover the household bills from their remaining accounts (e.g., using P2's Non-Registered to cover P1's shortage), ensuring you don't artificially hit $0 while your spouse is still wealthy.

3. **OAS Clawback Protection (Age 65+)**
   - The engine monitors the Old Age Security (OAS) recovery tax threshold (e.g., $93,454 in 2026).
   - Once receiving OAS, the engine actively **caps taxable withdrawals** (like RRSP/RRIF) to stay below this limit, filling any remaining spending shortfall with tax-free TFSA or non-registered funds.

4. **Smart Withdrawal Hierarchy**
   - **Before 65 (No OAS):** Draws down RRSP/RRIF aggressively before touching Non-Registered or TFSA. This reduces the balance before forced RRIF minimums begin at age 71.
   - **After 65 (Receiving OAS):** RRIF minimums → RRSP/RRIF (capped at OAS threshold) → Non-Registered → TFSA → RRSP (only if absolutely necessary).

5. **🔥 RRSP Meltdown Strategy (Early Retirement)**
   - If you retire before 65, you have "gap years" with very low income before CPP/OAS kicks in.
   - You can enable the **RRSP Meltdown** on the Strategy tab to proactively withdraw extra RRSP funds to fill up low tax brackets (e.g., the lowest 14% federal bracket).
   - The after-tax proceeds are automatically "reinvested" into your TFSA up to your annual contribution limit, shielding future growth from taxes. Any excess proceeds are automatically spilled over into your Non-Registered account.

6. **Pension Income Splitting**
   - Enable this on the Strategy tab to split up to 50% of eligible pension income (including RRIF withdrawals at age 65+) with your spouse, lowering your combined household tax bill.

### 💾 Saving & Loading Your Plan

- **Save**: Click the purple **Save** button → downloads a `.json` file
- **Load**: Click **Load** → choose a saved `.json` file, or drag & drop onto the Personal tab
- **New**: Click **New** → clears all data for a fresh start

> ⚠️ Your data is ONLY in the downloaded JSON file. There's no cloud backup. Keep your JSON safe!

### 📄 JSON File Format & Versioning

The saved JSON includes a `version` field (e.g., `"1.0.0"`). When tax rules change in future years:
1. We'll update `constants.js` with new brackets
2. We'll add migration logic in `dataManager.js`
3. Your old JSON files will **automatically upgrade** when loaded — no data loss

---

## Version Control Guide

### Initial Setup (Git)

```bash
cd ~/Documents/canadian-retirement-planner

# Initialize a fresh git repository
git init

# Create a .gitignore
cat > .gitignore << 'EOF'
# OS files
.DS_Store
Thumbs.db

# Editor files
.vscode/
.idea/
*.swp
*.swo

# Test files
test_*.json
EOF

# Stage all files
git add .

# Make your first commit
git commit -m "Initial release: Canadian Retirement Planner v1.0.0"
```

### Recommended Branching Strategy

```bash
# For making changes, create a branch
git checkout -b feature/update-2027-tax-brackets

# Make your changes to constants.js, etc.
# ...

# Stage and commit
git add .
git commit -m "Update tax brackets to 2027 values"

# Merge back to main
git checkout main
git merge feature/update-2027-tax-brackets

# Tag the release
git tag -a v1.1.0 -m "2027 tax bracket update"
```

### Push to GitHub (Private Repo)

```bash
# Create a private repo on GitHub first, then:
git remote add origin git@github.com:YOUR_USERNAME/canadian-retirement-planner.git
git push -u origin main
git push --tags
```

### Updating Tax Rates (Annual Workflow)

When CRA publishes new tax brackets (usually November for the next year):

1. **Create a branch**: `git checkout -b update/2027-tax-year`
2. **Update** `js/constants.js`:
   - `TAX_YEAR`
   - Federal and provincial brackets
   - CPP/OAS maximums
   - RRSP/TFSA limits
3. **Bump** `SCHEMA_VERSION` in `constants.js` if the JSON structure changed
4. **Add migration** in `dataManager.js` if needed (only when fields are added/removed)
5. **Test** by loading an old JSON file → verify it migrates cleanly
6. **Commit & tag**: `git tag -a v1.2.0 -m "2027 tax year update"`

### Key Files to Version

| File | When to Update |
|------|---------------|
| `js/constants.js` | Every tax year (brackets, limits, CPP/OAS amounts) |
| `js/dataManager.js` | Only when JSON schema changes (add migration) |
| `js/taxEngine.js` | Only if tax calculation rules change (rare) |
| `js/cppOas.js` | When CPP/OAS formula parameters change |
| `index.html` | When adding new UI features |
| `css/styles.css` | When changing design |

---

## How the Tax Calculation Works

```
Employment Income
+ RRSP/RRIF Withdrawals
+ CPP + OAS
+ Net Rental Income
+ Interest Income
+ Grossed-up Dividends (eligible: ×1.38, non-eligible: ×1.15)
+ 50% of Capital Gains
─ RRSP Deduction
= Total Taxable Income

Federal Tax = progressive brackets applied to taxable income
           − Basic Personal Amount credit
           − Age Credit (65+)
           − Pension Income Credit
           − Dividend Tax Credits
           − OAS Clawback (15% above $93,454)

Provincial Tax = same structure, province-specific brackets & credits

Total Tax = Federal + Provincial
After-Tax = Gross Income − Total Tax
```

---

## Disclaimer

⚠️ This tool provides **estimates only**. Tax rules change annually and individual situations vary. Consult a qualified financial advisor and the [Canada Revenue Agency](https://www.canada.ca/en/revenue-agency.html) for advice specific to your situation.

---

## License

This project is for personal use. All tax data sourced from public CRA publications for the 2026 tax year.
