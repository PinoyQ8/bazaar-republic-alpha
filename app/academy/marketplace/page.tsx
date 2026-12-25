// Location: app/academy/marketplace/page.tsx
import VirtualMarketplaceLab from "@/components/academy/VirtualMarketplaceLab";

export const metadata = {
  title: "Virtual Marketplace Lab | Bazaar Academy",
  description:
    "Interactive Web3 practice marketplace with 100 virtual Test-Pi, 48h escrow timelock, 5-Elder dispute arbitration, order chat, and verified reviews.",
};

export default function AcademyMarketplacePage() {
  return <VirtualMarketplaceLab />;
}
