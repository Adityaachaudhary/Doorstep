import {
  Briefcase,
  CreditCard,
  FileText,
  LayoutDashboard,
  Mail,
  Settings,
  User,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  Icon: LucideIcon;
}

/** Sidebar order from docs/appflow.md section 2. */
export const PRIMARY_NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/jobs", label: "Jobs", Icon: Briefcase },
  { href: "/applications", label: "Applications", Icon: FileText },
  { href: "/outreach", label: "Outreach", Icon: Mail },
  { href: "/profile", label: "Profile", Icon: User },
];

export const SECONDARY_NAV: NavItem[] = [
  { href: "/billing", label: "Billing", Icon: CreditCard },
  { href: "/settings", label: "Settings", Icon: Settings },
];
