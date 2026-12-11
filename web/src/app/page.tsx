import { AgentsStrip } from "@/components/agents-strip";
import { CommunityBanner } from "@/components/community-banner";
import { ContributeBanner } from "@/components/contribute-banner";
import { Creator } from "@/components/creator";
import { CTA } from "@/components/cta";
import { Footer } from "@/components/footer";
import { FourFiles } from "@/components/four-files";
import { FrameworkFiles } from "@/components/framework-files";
import { GuideDownload } from "@/components/guide-download";
import { Hero } from "@/components/hero";
import { HowItWorks } from "@/components/how-it-works";
import { HowItWorksFlow } from "@/components/how-it-works-flow";
import { JBRegistry } from "@/components/jb-registry";
import { LaptopMockup } from "@/components/laptop-mockup";
import { Nav } from "@/components/nav";
import { PreDeploy } from "@/components/pre-deploy";
import { Problems } from "@/components/problems";
import { Stack } from "@/components/stack";
import { Testimonials } from "@/components/testimonials";
import { frameworkFacts } from "@/lib/framework-facts";
import { readPrompt } from "@/lib/read-prompt";

export default function HomePage() {
  // Read at build time so the hero's Copy button hands over the real planning
  // prompt with no network round trip. readPrompt throws in production when the
  // file is missing, which is what we want: a hero whose one action is dead is
  // worse than a failed build.
  const planningPrompt = readPrompt("CLAUDE_PROMPT.md");
  // The hero is a client component, so the version is read here and passed
  // down rather than imported there: frameworkFacts reads the filesystem.
  const { cliVersion } = frameworkFacts();

  return (
    <>
      <Nav />
      <main>
        <Hero prompt={planningPrompt} version={cliVersion} />
        <AgentsStrip />
        <HowItWorksFlow />
        <FourFiles />
        <LaptopMockup />
        <Stack />
        <JBRegistry />
        <FrameworkFiles />
        <PreDeploy />
        <Problems />
        <HowItWorks />
        <GuideDownload variant="band" />
        <Testimonials />
        <ContributeBanner />
        <Creator />
        <CommunityBanner />
        <CTA />
      </main>
      <Footer />
    </>
  );
}
