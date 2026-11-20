import { currentUser } from "@/lib/auth";
import { Footer, Header } from "@/components/chrome";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <>
      <Header user={user} />
      <main id="top">{children}</main>
      <Footer />
    </>
  );
}
