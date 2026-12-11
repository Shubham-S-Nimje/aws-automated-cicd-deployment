import "./globals.css";

export const metadata = {
  title: "Deployment Manager",
  description: "Track application deployments across environments",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
