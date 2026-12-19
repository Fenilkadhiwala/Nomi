# Nomi group shopping

This extends an existing Nomi installation. Keep the existing PostgreSQL database, authentication, households, chat, catalog, pg_trgm extension and cart tables. The migration creates separate tables for shared lines, order snapshots and repayments. Run it with the role that owns nomi_shared_lines and nomi_orders, has CREATE on the public schema and can update products.image_url. It does not alter existing cart tables or require REFERENCES on them. It does not bootstrap a blank database.

From the nomi directory, with DATABASE_URL pointing to the intended database and APP_ORIGIN matching the app origin, run these commands.

```sh
yarn shopping:migrate && yarn dev
```

Open the dashboard with two different member accounts in the same group. The Cart button and built-in catalog work independently of Bedrock. Conversational shopping requires the existing AWS, MCP and chat setup. Use the Node runtime with tsx available for the grocery MCP process.

1. Ask Nomi to add milk or paste a descriptive Walmart, Costco or Instacart product link. Link handling searches up to six URL paths, without visiting the retailer. Opaque links need a typed product name. A single unambiguous chat request can add a catalog item directly. For alternatives, tap the desired product. Verify quantities in Cart.
2. Set shares in chat. With bread, milk and butter in the cart, send “Bread for me” and “Milk common and butter for Aarav and Riya” on separate lines of one message. Substitute two unique member names. Check that bread is yours, milk is for everyone and butter is only for the two named members. Other products keep their shares unless you say “everything else common”. Try “Thanks” after the estimate and verify that the reply leaves checkout and preferences alone.
3. Fenil sends “place order”. Check the estimated shares and type “looks good”. Only the initiating member can advance the review. Editing the cart or changing membership requires another review. A checkout step expires after 30 minutes of inactivity.
4. Jainam sends “I will make payment”. Only Jainam sees the private approval form. Choose the payment method and pickup or delivery, then approve. The delivery address is stored in nomi_order_details and is excluded from the group response and chat history. The method is a label. Never enter a card number in chat. “Let someone else pay” releases the payer slot. “Cancel checkout” by the initiator keeps the cart intact.
5. The default flow creates a Nomi order. Buy separately, then use the payer’s chat card to record the receipt. Include tax and fees and set unavailable lines to zero. Confirming payment saves the receipt and asks the payer whether to post the proposed split. Closing the prompt leaves balances unchanged. This is a payer attestation. Nomi does not verify an external purchase or fulfill deliveries.
6. “Nomi, please add split for order #42” previews the split. Only the payer can post it with “confirm split for order #42” or Add to Expenses in Orders. Repeat requests cannot double-charge members. The payer has no debt to themselves. Fees are divided among positive shares. Ties on pennies use ascending member IDs.
7. “I paid Jainam $10 for order #42” asks Jainam to confirm in chat. Only confirmation removes the balance. The amount must match a full outstanding share on one order. Partial and cross-order settlements are unsupported.

## Optional Stripe test checkout

Use a separate development group. Configure APP_ORIGIN, STRIPE_SECRET_KEY (a test key starting with sk_test_) and STRIPE_WEBHOOK_SECRET on the server. Restart Next.js. Use the Stripe CLI in test mode to forward events locally and set the webhook secret to the signing secret printed by the listener.

```sh
stripe listen --events checkout.session.completed,checkout.session.expired --forward-to localhost:3000/api/shopping/webhook
```

Select Stripe test in the private form. Only a signed test webhook or a server-side retrieval of the matching paid Checkout Session can mark this test order paid. Test payments never post shares. The browser redirect alone cannot mark the order paid. Resume the same session from chat if the browser was closed. Expired sessions are cancelled by the webhook. Test orders appear with an explicit label and are excluded from real balances and repayment claims. Live payment keys are disabled. No retailer receives a purchase.

## Shared state

The LangGraph checkout node handles one user turn and returns. PostgreSQL stores the group review separately from per-member conversation checkpoints. A group transaction checks the current cart fingerprint, review token and actor. Approval records ordered_by separately from payer_id. Amounts are calculated in integer cents from the receipt snapshot. The unique order and member key prevents duplicate expenses.

## Product choices

Use “milk” or “show milk options” to browse. Use “add milk” to request your usual. Two consecutive matching personal selections take priority. Three matching group choices involving at least two members establish a group default, unless the requester has a conflicting pick. Common requests skip personal defaults. Only deliberate selections count, within the latest 100 choices for that term and group over 90 days. Explicit brands have their own search term. Auto-adds never reinforce themselves.

The migration preserves existing photos, applies exact catalog matches from data/product-photos.json and gives all remaining rows a local product-label URL. The image links are third-party examples and may change. Review photo rights and replace them with authorized supplier URLs before launching. An unavailable photo falls back to the label. Rerun the migration to backfill any externally imported rows.

## Verification

Run `yarn shopping:test` for offline checks. Set NOMI_TEST_DATABASE_URL to a dedicated PostgreSQL test database with schema creation privileges to also run the transaction test. It uses a randomly named schema and removes it after the test. Run `yarn build --webpack` for the production build.
