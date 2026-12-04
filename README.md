# Jayed Hossain's HSC ICT MCQ Portal

MERN-style monorepo: a Next.js React client in `apps/web` and an Express + MongoDB API in `apps/api`.

## Run locally

1. Run `npm install` from the repository root.
2. Run `npm run setup`. This creates `apps/api/.env` with a random JWT secret and `apps/web/.env`, preserving existing files.
3. Start a local MongoDB instance on port 27017, or set `MONGODB_URI` in `apps/api/.env` to your MongoDB connection string.
4. Run `npm run dev`.

On Windows PowerShell, if `npm` fails with "npm.ps1 cannot be loaded because running scripts is disabled", use `npm.cmd` for each command:

```powershell
npm.cmd install
npm.cmd run setup
npm.cmd run dev
```

This uses npm's Windows command launcher without changing PowerShell execution policy. Run commands from the repository root so npm can resolve both workspaces.

MongoDB must be reachable before the API starts. Email features additionally require SMTP settings in `apps/api/.env`. For Gmail, create a Google App Password and use it as `SMTP_PASS`; never commit environment files. The default setup leaves email verification disabled for local development.

To run a production build locally, run `npm run build` followed by `npm start` (use `npm.cmd` in PowerShell as above).

The web app runs at `http://localhost:3000`; the API runs at `http://localhost:5000`.

The web app proxies browser API requests through its own origin at `/backend-api`. Set `NEXT_PUBLIC_API_URL` on the web project to the upstream API base URL, including `/api`. Set `CLIENT_URL` on the API project to include the web origin for sign-in and other authenticated writes. After switching an existing deployment to this proxy, sign in again so the browser receives cookies for the web host.

The portal opens in guest mode. Guests can practice and view a temporary result; sign-in is required for history, performance data, and staff areas. Public registration always creates a student account—teacher and moderator accounts must be provisioned separately.

To load the initial HSC ICT chapters, sample question, and demo accounts, run `npm run seed -w @jayed/api` after configuring MongoDB. The seeded student (`student@example.com`), teacher (`jayed@example.com`), and moderator (`moderator@example.com`) use password `12345678` by default. Set `SEED_PASSWORD` to override it.

Question-editor English generation is configured to use the MyMemory translation API by default. It needs no key for basic use; configure `TRANSLATION_PROVIDER` and `TRANSLATION_API_URL` for a different or self-hosted provider.

## Direct board questions

Signed-in students can open **ডিরেক্ট বোর্ড প্রশ্ন**, choose a year and board, and reveal the answer and explanation for each published MCQ. The filter includes questions from the selected paper and published questions tagged with the selected board and year. Questions from other papers retain their source paper and original question numbers. Teachers and moderators can open **ডিরেক্ট বোর্ড প্রশ্ন ইমপোর্ট**, download the Excel (.xlsx) template, upload a completed workbook, and import from the preview.

Each workbook contains one paper in a single **Questions** worksheet. The first tag in the first question row identifies the paper, for example `DB'25` for Dhaka Board 2025. Enter the original question number, Bangla question, four options, correct option (A–D), and Bangla explanation on each row. For a shared stimulus, use the same **Stimulus ID** on each relevant row and fill **Stimulus BN** or **Stimulus Rich BN** on one of those rows. Use the plain Bangla column or its corresponding rich-content column for each field. For an image block, use an HTTP(S) image URL or attach the image and put its exact filename in `url`.

The **Tags** column accepts comma-separated board references such as `RB'25, Ctg.B'23`. Tags use the last two digits of years from 2000 through 2099. Each question automatically includes the source paper's board and year. Use `published` in **Status** for questions students should see. Empty status cells and previously imported questions default to published. The `draft` and `archived` statuses keep questions out of student results.

The API stores each paper as one document in `direct_questions` on the configured MongoDB database. A unique index enforces one paper per year and board. Preview validates the paper before publication. Image attachments use the existing Cloudinary upload during preview.

## Question images

Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in the API environment (locally in `apps/api/.env`, and separately in API hosting settings). Keep these values server-side and rotate any secret exposed in chat or source control. No unsigned upload preset is required.

Teachers and moderators can upload JPEG, PNG, or WebP images up to 3 MB in the rich question editor. `POST /api/questions/images` accepts one multipart `image` file and returns `{ data: { url, publicId } }`. Cloudinary validates the image and limits dimensions proportionally to 4096 × 4096 without cropping diagram content. URLs are stored in the existing rich image blocks for questions, options, explanations, answers, and stimuli.

For spreadsheet imports, attach up to 30 separate image files and use exact filenames in rich JSON cells, for example `[{"type":"image","url":"diagram.png","alt":"Circuit diagram"}]`. The import panel uploads attachments first, then sends a filename-to-URL `imageMap` JSON field with the spreadsheet to `/api/questions/import/validate`. All rich columns support the same mapping. Existing HTTP/HTTPS image URLs remain supported and are never downloaded by the API. Images embedded inside Excel files are not extracted; export and attach them separately. A plain cell containing only a filename is not an image block.

Successful question images are retained when questions are edited or archived because previous exam snapshots can still reference them. Uploading attachments and then cancelling or failing validation can leave unused assets; operators can review these in the Cloudinary `mcq-master/question-images` folder. Failed-upload cleanup emits a generic warning without provider credentials. Missing configuration disables uploads without affecting existing questions or practice. No database migration is required.
