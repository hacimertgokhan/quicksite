import { useState, useEffect, type ReactNode } from "react";
import { Dialog, Tooltip } from "radix-ui";
import {
  ChartNoAxesColumn,
  ChevronRight,
  Globe2,
  Layers3,
  LogOut,
  Menu,
  PanelLeftOpen,
  PanelLeftClose,
  UserRound,
  Users,
  Waypoints,
  X,
} from "lucide-react";
import type { User } from "./Account";
import { Button } from "@/components/ui/button";
import "./Navigation.css";

const pages = [
  ["Sites", Layers3],
  ["Domains", Globe2],
  ["MCP", Waypoints],
  ["Traffic", ChartNoAxesColumn],
  ["Team", Users],
  ["Account", UserRound],
] as const;
type Props = {
  user: User;
  page: number;
  select: (i: number) => void;
  exit: () => void;
  sites: number;
  domains: number;
  children: ReactNode;
};

export function Navigation({
  user,
  page,
  select,
  exit,
  sites,
  domains,
  children,
}: Props) {
  const [drawer, open] = useState(false);
  const [rail, toggle] = useState(
    () => localStorage.getItem("qs-nav") === "rail",
  );
  useEffect(() => {
    const desktop = matchMedia("(min-width: 821px)");
    const close = () => open(false);
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, []);
  const [title, Current] = pages[page];
  const jump = (i: number) => {
    select(i);
    open(false);
    window.scrollTo(0, 0);
  };
  const groups = [
    { title: "Workspace", items: [0, 1, 3] },
    {
      title: "Manage",
      items: [
        ...(user.role !== "Viewer" ? [2] : []),
        ...(user.role === "Owner" ? [4] : []),
        5,
      ],
    },
  ];
  const logo = (
    <span className="qs-logo">
      <img src="/mark.svg" alt="" width={24} height={24} />
      <span>Quicksite</span>
    </span>
  );
  function panel(mobile = false) {
    const compact = !mobile && rail;
    return (
      <div className="qs-panel" data-rail={compact}>
        <div className="qs-head">
          {logo}
          {mobile ? (
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close menu">
                <X />
              </Button>
            </Dialog.Close>
          ) : (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}
              title={rail ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!rail}
              onClick={() => {
                localStorage.setItem("qs-nav", rail ? "full" : "rail");
                toggle(!rail);
              }}
            >
              {rail ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
          )}
        </div>
        <nav aria-label="Main navigation">
          {groups.map((group) => (
            <div className="qs-group" key={group.title}>
              <div className="qs-label">{group.title}</div>
              {group.items.map((i) => {
                const [name, Icon] = pages[i];
                const item = (
                  <button
                    key={name}
                    aria-label={name}
                    aria-current={i === page ? "page" : undefined}
                    onClick={() => jump(i)}
                  >
                    <Icon />
                    <span>{name}</span>
                    {i < 2 && (
                      <small aria-hidden>{i === 0 ? sites : domains}</small>
                    )}
                  </button>
                );
                return compact ? (
                  <Tooltip.Root key={name}>
                    <Tooltip.Trigger asChild>{item}</Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Content
                        className="qs-tip"
                        side="right"
                        sideOffset={10}
                      >
                        {name}
                      </Tooltip.Content>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                ) : (
                  item
                );
              })}
            </div>
          ))}
        </nav>
        <div className="qs-bottom">
          <button
            className="qs-profile"
            onClick={() => jump(5)}
            aria-label="Open profile"
            title={user.username + " · " + user.role}
          >
            <span className="qs-avatar">{user.username[0].toUpperCase()}</span>
            <span className="truncate">
              {user.username}
              <small>{user.role}</small>
            </span>
          </button>
          <Button
            size="icon-sm"
            aria-label="Sign out"
            title="Sign out"
            variant="ghost"
            onClick={exit}
          >
            <LogOut />
          </Button>
        </div>
      </div>
    );
  }
  return (
    <Tooltip.Provider delayDuration={180}>
      <div className="workspace" data-rail={rail}>
        <aside className="qs-sidebar">{panel()}</aside>
        <div className="desk">
          <header className="qs-top">
            <Dialog.Root open={drawer} onOpenChange={open}>
              <Dialog.Trigger asChild>
                <Button
                  className="qs-menu"
                  variant="ghost"
                  size="icon"
                  aria-label="Open menu"
                >
                  <Menu />
                </Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="qs-backdrop" />
                <Dialog.Content
                  className="qs-drawer"
                  aria-describedby={undefined}
                >
                  <Dialog.Title className="sr-only">
                    Quicksite navigation
                  </Dialog.Title>
                  {panel(true)}
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
            <span className="qs-crumb">
              {page < 2 || page === 3 ? "Workspace" : "Manage"}
              <ChevronRight />
            </span>
            <Current />
            <strong>{title}</strong>
            <span className="host">{location.host}</span>
            <button
              className="qs-mobile-avatar qs-avatar"
              aria-label="Profile settings"
              onClick={() => jump(5)}
            >
              {user.username[0].toUpperCase()}
            </button>
          </header>
          {children}
        </div>
      </div>
    </Tooltip.Provider>
  );
}
