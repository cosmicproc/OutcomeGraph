import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "./globals.css";

import {
    ColorSchemeScript,
    createTheme,
    mantineHtmlProps,
    MantineProvider,
} from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import type { Metadata } from "next";
import { Outfit } from "next/font/google";
import { Suspense } from "react";

import RootUILayout from "./lib/layoutUI";

const theme = createTheme({});

const libreBaskerville = Outfit({
    subsets: ["latin"],
    weight: ["400", "700"],
});

export const metadata: Metadata = {
    title: process.env.NEXT_PUBLIC_APP_NAME,
    icons: {
        icon: "/outcomegraph.png",
    },
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en" {...mantineHtmlProps}>
            <head>
                <ColorSchemeScript />
            </head>
            <body
                className={`${libreBaskerville.className} flex min-h-screen flex-col`}
            >
                <MantineProvider theme={theme}>
                    <Notifications position="top-right" />
                    <Suspense>
                        <RootUILayout>{children}</RootUILayout>
                    </Suspense>
                </MantineProvider>
            </body>
        </html>
    );
}
