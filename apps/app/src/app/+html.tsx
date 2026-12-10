import { type PropsWithChildren } from 'react';
import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';

/**
 * Root HTML for the static web build (Expo Router SDK 58). Runs only in Node at export time.
 * - apple-itunes-app: Safari's smart app banner (briefing 4.8), only once the App Store id is known.
 * - robots noindex: invitation and ticket pages are personal and must never be indexed.
 * No external fonts or scripts (briefing 2.2, 8.3).
 */
const IOS_APP_ID = process.env.EXPO_PUBLIC_IOS_APP_ID;

export default function Root({ children }: PropsWithChildren) {
  const { headNodes, bodyNodes, htmlAttributes, bodyAttributes } = useServerDocumentContext();
  return (
    <html lang="de" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta name="robots" content="noindex, nofollow" />
        <meta name="referrer" content="no-referrer" />
        {IOS_APP_ID ? <meta name="apple-itunes-app" content={`app-id=${IOS_APP_ID}`} /> : null}
        <ScrollViewStyleReset />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
