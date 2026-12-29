// Location: app/explorer/analytics/page.tsx
import PiMainnetAnalyticsWorkbench from "@/components/explorer/PiMainnetAnalyticsWorkbench";

export const metadata = {
  title: "Pi Mainnet On-Chain Data Analysis | Bazaar Republic",
  description:
    "Interactive, forensically reconciled Pi Network Mainnet data analysis: 100B genesis vault supply audit, migration distributor buffers, Protocol v28 throughput, claimable lockup horizons, and macro-liquidity simulator.",
};

export default function PiMainnetAnalyticsPage() {
  return <PiMainnetAnalyticsWorkbench />;
}
