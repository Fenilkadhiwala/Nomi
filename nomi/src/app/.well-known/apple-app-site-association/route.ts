// Application identifier from the App Store provisioning profile.
export function GET() {
  return Response.json({
    applinks: {
      apps: [],
      details: [
        {
          appID: "93UA8N5PR8.com.shopwithnomi.app",
          paths: ["/reset-password"],
        },
      ],
    },
  });
}
