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

The portal opens in guest mode. Guests can practice and view a temporary result; sign-in is required for history, performance data, and staff areas. Public registration always creates a student account—teacher and moderator accounts must be provisioned separately.

To load the initial HSC ICT chapters, sample question, and demo accounts, run `npm run seed -w @jayed/api` after configuring MongoDB. The seeded student (`student@example.com`), teacher (`jayed@example.com`), and moderator (`moderator@example.com`) use password `12345678` by default. Set `SEED_PASSWORD` to override it.

Question-editor English generation is configured to use the MyMemory translation API by default. It needs no key for basic use; configure `TRANSLATION_PROVIDER` and `TRANSLATION_API_URL` for a different or self-hosted provider.

## Question images

Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in the API environment (locally in `apps/api/.env`, and separately in API hosting settings). Keep these values server-side and rotate any secret exposed in chat or source control. No unsigned upload preset is required.

Teachers and moderators can upload JPEG, PNG, or WebP images up to 3 MB in the rich question editor. `POST /api/questions/images` accepts one multipart `image` file and returns `{ data: { url, publicId } }`. Cloudinary validates the image and limits dimensions proportionally to 4096 × 4096 without cropping diagram content. URLs are stored in the existing rich image blocks for questions, options, explanations, answers, and stimuli.

For spreadsheet imports, attach up to 30 separate image files and use exact filenames in rich JSON cells, for example `[{"type":"image","url":"diagram.png","alt":"Circuit diagram"}]`. The import panel uploads attachments first, then sends a filename-to-URL `imageMap` JSON field with the spreadsheet to `/api/questions/import/validate`. All rich columns support the same mapping. Existing HTTP/HTTPS image URLs remain supported and are never downloaded by the API. Images embedded inside Excel files are not extracted; export and attach them separately. A plain cell containing only a filename is not an image block.

Successful question images are retained when questions are edited or archived because previous exam snapshots can still reference them. Uploading attachments and then cancelling or failing validation can leave unused assets; operators can review these in the Cloudinary `mcq-master/question-images` folder. Failed-upload cleanup emits a generic warning without provider credentials. Missing configuration disables uploads without affecting existing questions or practice. No database migration is required.
