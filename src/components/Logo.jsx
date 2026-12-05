import PlanLogo from "@/components/PlanLogo";

export const LOGO_URL = "/favicon.ico";

export default function Logo({ className = "h-8 w-8", rounded = "rounded-[10px]" }) {
  return <PlanLogo className={`${className} ${rounded} overflow-hidden`} defaultSrc={LOGO_URL} />;
}
