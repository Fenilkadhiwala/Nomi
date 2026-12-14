import type { Metadata } from "next";

import "./globals.css";
import "@mantine/core/styles.css";
import { MantineProvider } from "@mantine/core";
import { mantineHtmlProps } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import "@mantine/notifications/styles.css";

export const metadata: Metadata = {
  title: "Nomi | Household groceries",
  description: "Plan grocery orders and split receipts with your household.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
      {...mantineHtmlProps}
    >
      <body className="min-h-full flex flex-col">
        <MantineProvider>
          <Notifications
            position="top-right"
            limit={3}
            autoClose={4500}
            zIndex={10000}
          />
          {children}
        </MantineProvider>
      </body>
    </html>
  );
}
