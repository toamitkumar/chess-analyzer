# Coach page

`page/index.html` is the page from the app (Tournaments, "Download coach page"). The workflow puts it on Cloudflare Pages behind a login.

Keep this in a **private** GitHub repository. The page has names and results of children. The chess-analyzer repository is public, so the page must never go there.

## Once: set it up

1. **Repository.** Create an empty private repository, for example `coach-page`, and put everything in this folder into it, also the hidden `.github` folder.
2. **Cloudflare.** Create a free account. Then:
   - Token: My Profile, API Tokens, Create Token, Create Custom Token. Permission: Account, Cloudflare Pages, Edit. Nothing else.
   - Account ID: shown under Workers & Pages.
3. **GitHub.** In the private repository: Settings, Secrets and variables, Actions.
   - Secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
   - Variable: `PAGES_PROJECT`, the name in the web address (small letters, digits, hyphens). Leave the player's name out of it.

   Then open Actions, "Publish coach page", Run workflow. This first run only makes the address, with an empty page.
4. **Login.** In the Cloudflare dashboard:
   1. Workers & Pages, your project, Settings: choose **Enable access policy**. This protects only the addresses of single uploads so far.
   2. Choose **Manage** on that policy. Under Access, Applications, select the project and **Configure**. Under Public hostname, delete the `*` in the Subdomain field and save. If it refuses, change the application name. Now the main address is protected.
   3. Go back to the project's Settings and choose **Enable access policy** again. There are now two applications: one for the main address, one for single uploads.
   4. In both, allow only the email addresses of the people who may read the page, for example yours and the coach's.
   5. Zero Trust, Integrations, Identity providers: add **One-time PIN**. It is not there by default. The coach then types his email address and gets a code; he needs no Cloudflare account.
5. Run the workflow again. It publishes only if both addresses ask for a login. Open the address in a private window and sign in once yourself before you send it.

## Each time: a new page

Download the coach page in the app, replace `page/index.html`, commit, and run the workflow. The address stays the same.

## Take it down

Delete the project in Cloudflare under Workers & Pages. Older pages stay in the history of this private repository.
