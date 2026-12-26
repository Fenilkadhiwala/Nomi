# Nomi for iOS and Android

Nomi uses React Native and Expo. The existing Next.js service handles sign-in, the catalog, AI chat, household permissions, checkout and the expense ledger. Mobile users and web users in the same environment share one account and one database. The app has native screens and a bottom tab bar for Chat, Cart, Ideas, Orders and Expenses.

Open **Owners** under a cart item, select everyone or individual members, and tap **Save owners**. Review the estimated split under **Before checkout**.

## Appearance and chat

Open the top-right profile to choose **System**, **White** or **Dark**. System follows the phone by default. The choice is saved on this device across launches and account changes.

Tap the top-left menu to change groups, or tap the name under Nomi to view members. Tap a bubble for the timestamp, Reply and Copy. Use **+** to search the catalog or type **@** to mention someone. The lightbulb opens meal ideas and prepares an editable request in Chat.

In a native build, tap the microphone to dictate a draft on supported iOS and Android 13+ devices. The speech model for the phone’s locale must be installed. Only the microphone tap can request access. Audio persistence is disabled. Tap **Use text** to edit the transcript before sending. Expo Go and older Android builds keep the mention shortcut.

The 1.0.2 runtime adds native appearance configuration and speech recognition. Install a fresh build before publishing updates for that runtime. Test System by changing the phone theme with a draft open. Check that White and Dark survive a restart. Test permission denial, cancel, backgrounding and editing a dictated request on a physical device.

## Run locally

Use Node 24 and Yarn Classic 1.22.22. Keep the `nomi` and `nomi-mobile` folders next to one another. The following commands start in the repository root. The backend needs its existing server environment and a configured development database. The mobile changes add no tables. Use test accounts and a test group.

In the first terminal, start the updated API.

```sh
cd nomi
yarn dev
```

In a second terminal, install the mobile dependencies and start Expo.

```sh
cd nomi-mobile
yarn install --frozen-lockfile
yarn start
```

Press **i** for an installed iOS Simulator or **a** for a running Android Emulator. The Expo client needs to support the SDK in package.json. You can also use a local native build with `yarn expo run:ios` or `yarn expo run:android` and the corresponding native toolchain. A native build is needed to test the custom URL scheme.

| Target | Default API in development |
| --- | --- |
| iOS Simulator | `http://127.0.0.1:3000` |
| Android Studio Emulator | `http://10.0.2.2:3000` |
| Physical phone | Set `EXPO_PUBLIC_API_ORIGIN` to a reachable server as described below |

For phone testing, deploy the updated API to a test host with HTTPS. Set `EXPO_PUBLIC_API_ORIGIN` in `nomi-mobile/.env.local` to its origin, without an API path or redirect. Restart Expo and scan its QR code from a compatible client. Use HTTPS if the native runtime blocks local HTTP. The phone's loopback address targets the phone itself.

For a release build the default origin is [shopwithnomi.com](https://shopwithnomi.com). **Deploy the backend changes before connecting the app to production.** A server running the older cookie-only endpoints will reject native sign-in. Ensure the direct host matches the deployment and configure the server's browser origin as usual. The optional web preview of these components expects the API under the same origin. The existing Next.js app remains the production website.

## Data and permissions

- Only public configuration belongs in the mobile environment. Keep database, signing, mail, payment and AI credentials on the server.
- The native client uses a separate session token in Expo SecureStore. Sign-out revokes it on the server when connected and removes the local copy. Browser sessions continue to use HTTP-only cookies and origin validation.
- Group invitations can be pasted from a Nomi email under **Join with invitation**. Installed native builds also handle `nomi://invite/<token>`. Automatic handoff from ordinary HTTPS links requires separate Apple and Android domain association files.
- Product choices, chat history and realtime updates use the same endpoints as the website. Group permissions, prices, split instructions and approval checks are enforced by the server.
- The payer approves each order. The regular flow records an internal Nomi order and a receipt for a purchase made separately. Stripe test checkout is available when the backend enables it. Expense posting requires a separate confirmation by the payer. A test checkout creates no real debt.

## Verify a change

Run these commands from the mobile folder.

```sh
yarn typecheck
yarn test
yarn expo export --platform ios --platform android
```

The test command also checks the local copies of the shared types, expense math and product choice helpers against the server. After intentionally updating their sources in the sibling project, run `node sync-shared.mjs` and review the generated changes. Run `yarn shopping:test` from the server folder to check its shopping logic. Use a dedicated test database for database integration tests.

## Device checks before release

1. Register a test account, customize a Buddy, restart the app and verify the session. Create a household and a private group, then join from a second account. Verify who can see each chat.
2. Ask for bread, adjust the quantity before selecting a product, then ask about milk. Check that the milk message contains only its own options. Open both phones and check for duplicate messages after backgrounding and reconnecting.
3. Change a cart quantity from the other device, then ask Nomi to make all items common except eggs for two named members. Review the images, amounts and participants at checkout. A cart change must invalidate an outdated approval.
4. From the requesting account, continue the review. Choose the other account as payer by claiming payment there. Only that account should see the approval form. Release payment and verify that someone else can claim it.
5. In a test group, record an internal order and a sample receipt. Check that balances stay unchanged until the payer approves the expense. Verify the amounts under both People and Groups and confirm a repayment from the payer account.
6. Check the keyboard, chat scroll arrow, back gesture, sign-out, cold start, network interruptions and invitation links on both platforms.

## Release settings

The proposed application ID for both platforms is `com.shopwithnomi.app`. Confirm ownership before registering it. The EAS preview profile targets internal distribution, including an Android APK. Signing credentials, a real-device test pass and store submissions are separate release steps. Expo export produces JavaScript and assets only.
