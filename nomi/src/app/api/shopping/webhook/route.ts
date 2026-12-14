import { reconcile, signedPayload } from "@/src/agents/payment/stripe";
import { stripeEnabled } from "@/src/services/order.service";
export async function POST(request: Request) {
  const body = await request.text();
  if (
    !stripeEnabled() ||
    !signedPayload(
      body,
      request.headers.get("stripe-signature") ?? "",
      process.env.STRIPE_WEBHOOK_SECRET!,
    )
  )
    return new Response(null, { status: 400 });
  const event = JSON.parse(body);
  if (
    ["checkout.session.completed", "checkout.session.expired"].includes(
      event.type,
    )
  )
    await reconcile(event.data.object);
  return Response.json({ received: true });
}
