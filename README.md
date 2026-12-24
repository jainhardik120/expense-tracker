# 💰 Expense Tracker

A modern, full-stack expense tracking application built with Next.js 15, tRPC, and PostgreSQL. Track your expenses, manage shared costs with friends, and gain insights into your spending patterns with beautiful analytics.
  
[![Next.js](https://img.shields.io/badge/Next.js-15-black?style=flat-square&logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![tRPC](https://img.shields.io/badge/tRPC-11-2596be?style=flat-square&logo=trpc)](https://trpc.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?style=flat-square&logo=postgresql)](https://www.postgresql.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](https://opensource.org/licenses/MIT)

![Dashboard](docs/screenshots/dashboard.webp)

## ✨ Features

- **💳 Accounts and credit cards** - Bank accounts, cash, UPI Lite and credit cards with limits, billing dates, utilisation and bills that are due, paid or upcoming
- **👥 Shared expenses** - Split any expense with friends, record who paid for whom, and keep a running balance per friend
- **🔁 EMIs and recurring payments** - Card EMIs with full instalment schedules (interest, GST, processing fees), subscriptions and yearly fees, plus an EMI calculator
- **🎯 Budget** - A yearly budget built from rules on categories and tags, with "how much can I spend" projections and a breakdown for every pay cycle
- **📈 Investments** - Mutual funds, ETFs, stocks, fixed deposits, EPF, gold and crypto with live prices, XIRR, asset allocation and a look-through into what your funds hold
- **💼 Salary and tax** - Salary structure, revisions, bonuses, payslip-level history, EPF credits and a projected income tax for the year
- **📥 Inbox** - Transaction SMS captured by the Android app, bank and card statements imported from PDFs or forwarded email, and balance checks that confirm the ledger matches the bank
- **🧾 Statement reconciliation** - Every imported statement is matched against your ledger to the paise, and anything missing is suggested as a new entry
- **📊 Reports** - Pay-cycle reports with a customisable template and PDF export
- **📱 Android app** - Native app with SMS capture, a home-screen widget and the same data as the web app

## 📸 Screenshots

The screenshots use a demo account filled with realistic sample data.

### Credit cards and payments due

![Credit cards, payments due this month and upcoming months](docs/screenshots/dashboard-payments.webp)

### Statements

![Statements table](docs/screenshots/statements.webp)

### EMIs and recurring payments

| EMIs | Recurring payments |
| --- | --- |
| ![EMIs](docs/screenshots/emis.webp) | ![Recurring payments](docs/screenshots/recurring.webp) |

![EMI calculator](docs/screenshots/emi-calculator.webp)

### Budget

![Budget](docs/screenshots/budget.webp)

### Investments

| Portfolio | Mutual fund analysis |
| --- | --- |
| ![Investments](docs/screenshots/investments.webp) | ![Mutual fund analysis](docs/screenshots/mutual-funds.webp) |

### Salary and tax

![Salary and tax](docs/screenshots/salary.webp)

### Inbox: SMS, statements, email and balances

| SMS waiting to be entered | Imported statements |
| --- | --- |
| ![SMS inbox](docs/screenshots/sms.webp) | ![Statement imports](docs/screenshots/imports.webp) |

| Reviewing a statement against the ledger | Statements forwarded by email |
| --- | --- |
| ![Statement review](docs/screenshots/import-review.webp) | ![Email inbox](docs/screenshots/email.webp) |

![Balance checks](docs/screenshots/balances.webp)

### Reports

![Reports](docs/screenshots/reports.webp)

### Android app

| Home | Spending | Statements | Investments | SMS |
| --- | --- | --- | --- | --- |
| <img src="docs/screenshots/android/home.webp" width="180" alt="Android home"> | <img src="docs/screenshots/android/spending.webp" width="180" alt="Android spending"> | <img src="docs/screenshots/android/statements.webp" width="180" alt="Android statements"> | <img src="docs/screenshots/android/investments.webp" width="180" alt="Android investments"> | <img src="docs/screenshots/android/sms.webp" width="180" alt="Android SMS inbox"> |

## 🚀 Tech Stack

### Frontend
- **[Next.js 15](https://nextjs.org/)** - React framework with App Router
- **[React 19](https://react.dev/)** - UI library
- **[TypeScript](https://www.typescriptlang.org/)** - Type safety
- **[TailwindCSS](https://tailwindcss.com/)** - Utility-first styling
- **[shadcn/ui](https://ui.shadcn.com/)** - Re-usable component library
- **[Radix UI](https://www.radix-ui.com/)** - Accessible UI primitives
- **[Lucide Icons](https://lucide.dev/)** - Beautiful icon set
- **[Recharts](https://recharts.org/)** - Charts and data visualization

### Backend
- **[tRPC](https://trpc.io/)** - End-to-end typesafe APIs
- **[Drizzle ORM](https://orm.drizzle.team/)** - TypeScript ORM
- **[Cloudflare D1](https://developers.cloudflare.com/d1/)** - SQLite database
- **[better-auth](https://www.better-auth.com/)** - Authentication solution

### State Management & Forms
- **[TanStack Query](https://tanstack.com/query)** - Server state management
- **[React Hook Form](https://react-hook-form.com/)** - Form handling
- **[Zod](https://zod.dev/)** - Schema validation
- **[nuqs](https://nuqs.47ng.com/)** - URL state management

### Developer Experience
- **[ESLint](https://eslint.org/)** - Code linting with security plugins
- **[Prettier](https://prettier.io/)** - Code formatting
- **[TypeScript](https://www.typescriptlang.org/)** - Static type checking
- **[Cloudflare Workers](https://workers.cloudflare.com/)** - Hosting, through OpenNext

## 📋 Prerequisites

Before you begin, ensure you have the following installed:

- **Node.js** 24.x or higher
- **pnpm** 11.x
- **Git**

## 🛠️ Installation

### 1. Clone the repository

```bash
git clone https://github.com/jainhardik120/expense-tracker.git
cd expense-tracker/web
```

### 2. Install dependencies

```bash
pnpm install
```

### 3. Set up environment variables

Create `web/.env`. `web/src/lib/env.ts` lists every variable and which ones are required.

### 4. Set up the database

Local development uses a D1 database that Wrangler keeps in `web/.wrangler`:

```bash
pnpm db:migrate:local
```

### 5. Start the development server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser to see the application.

## 🗄️ Database Schema

The application uses a multi-tenant architecture where all data is scoped by `userId`. Key entities include:

- **users** - User accounts and profiles
- **sessions** - Authentication sessions
- **bankAccount** - User's financial accounts
- **statements** - All transactions (expenses, transfers, etc.)
- **friendsProfiles** - People involved in shared expenses
- **splits** - How expenses are divided among friends
- **selfTransferStatements** - Transfers between user's own accounts

## 📁 Project Structure

```
src/
├── app/                    # Next.js App Router
│   ├── (auth)/            # Authentication routes (login/register)
│   ├── (main)/            # Protected app routes
│   │   ├── sessions/      # Expense tracking sessions
│   │   ├── statements/    # Transaction management
│   │   └── aggregated/    # Analytics and summaries
│   └── api/               # API routes
├── components/            # Reusable React components
│   ├── ui/               # shadcn/ui components
│   └── data-table/       # Table components with filtering
├── server/               # Backend logic
│   ├── routers/          # tRPC routers
│   └── helpers/          # Helper functions
├── db/                   # Database configuration
│   └── schema.ts         # Drizzle schema definitions
├── lib/                  # Utility functions and configurations
└── hooks/                # Custom React hooks
```

## 🎯 Available Scripts

```bash
# Development
pnpm dev              # Start development server with Turbopack
pnpm preview          # Build the Worker and run it locally

# Database
pnpm db:generate      # Generate migration files
pnpm db:migrate:local # Apply migrations to the local database
pnpm db:migrate       # Apply migrations to production

# Code Quality
pnpm lint             # Run ESLint
pnpm typecheck        # Run TypeScript type checking
pnpm format           # Format code with Prettier

# Analysis
pnpm duplicate:check  # Check for code duplication
pnpm update:check     # Check for dependency updates
```

## 🌐 Deployment

The app runs on Cloudflare Workers with a D1 database. A push to `master` that changes `web/` runs `.github/workflows/deploy-web.yml`, which applies pending migrations and deploys.

The workflow needs the repository secret `CLOUDFLARE_API_TOKEN` and the variables `CLOUDFLARE_ACCOUNT_ID`, `NEXT_PUBLIC_POSTHOG_KEY` and `NEXT_PUBLIC_POSTHOG_HOST`. The other settings are Worker secrets, set once with `wrangler secret put`.

To deploy by hand, export the same values and run `pnpm run deploy` in `web/`.

To host your own copy, create a database with `wrangler d1 create`, then put its ID, your Worker name and your route in `web/wrangler.jsonc`.

## 🤖 Android Release Automation

The Android GitHub Actions workflow at `.github/workflows/main.yml` now publishes the release `.aab` to the Google Play `internal` track as part of the `master` release pipeline. A separate `release` trigger remains as a fallback for manually published GitHub releases.

Before that release job can succeed:

1. Enable the Google Play Android Developer API for the Google Cloud project tied to your Play Console account.
2. Create a service account key in JSON format.
3. Add that service account under Google Play Console `Users and permissions` and grant it access to `com.jainhardik120.expensetracker`.
4. Add the JSON file contents to the repository GitHub secret `PLAYSTORE_SERVICE_ACCOUNT_JSON`.
5. Make sure the app already exists in Play Console and has had its first upload created manually.

## 🤝 Contributing

Contributions are welcome! Please follow these steps:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Development Guidelines

- Follow the existing code style
- Run `pnpm lint` and `pnpm typecheck` before committing
- Write meaningful commit messages
- Update documentation as needed

## 📝 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- [Next.js](https://nextjs.org/) - The React Framework
- [shadcn/ui](https://ui.shadcn.com/) - Beautiful UI components
- [tRPC](https://trpc.io/) - End-to-end typesafe APIs
- [Drizzle ORM](https://orm.drizzle.team/) - TypeScript ORM

## 📧 Contact

For questions or feedback, please open an issue on GitHub.

---

Built with ❤️ using Next.js 15
