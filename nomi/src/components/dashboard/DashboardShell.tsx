"use client";

import {
  Box,
  Burger,
  Button,
  Divider,
  Drawer,
  Group,
  Loader,
  ScrollArea,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";

import {
  HouseLineIcon,
  SignOutIcon,
  ShoppingCartIcon,
  WalletIcon,
  ChatCircleDotsIcon,
  ReceiptIcon,
} from "@phosphor-icons/react";
import { getDisplayMemberCount } from "@/src/lib/nomi/nomi-member";
import { useRouter, useSearchParams } from "next/navigation";

import { useCallback, useEffect, useRef, useState } from "react";

import { getLoggedInUser, getMyGroups, logoutUser } from "@/src/apis/api";

import { getApiError } from "@/src/lib/api/get-api-error";
import { notify } from "@/src/lib/notifications/notifications";

import type { AuthUser } from "@/src/types/types";

import { DashboardChat } from "./DashboardChat";
import { GroupSidebar } from "./GroupSidebar";
import styles from "./ShoppingChat.module.css";
import { Expenses } from "../Expenses";
import { Shopping, type Panel } from "../Shopping";
import { GroupHeader } from "./GroupHeader";
import { GroupProfileDrawer } from "./GroupProfileDrawer";

import { getMyBuddy } from "@/src/lib/buddy/buddy-api";
import type { BuddyConfig } from "@/src/lib/buddy/buddy-schema";

import { useGroupStore } from "@/src/store/useGroupStore";

import {
  BACKGROUND,
  GREEN,
  MUTED,
  SIDEBAR_MUTED,
  TEXT,
} from "@/src/utils/constants";
import { BuddyUserAvatar } from "../Buddy/BuddyUserAvatar";

// =====================================================
// SIDEBAR PROPS
// =====================================================

interface SidebarContentProps {
  user: AuthUser;
  onLogout: () => Promise<void>;
  loggingOut: boolean;
  canCreateHousehold: boolean;
  onCreateHousehold: () => void;
  onNavigate: () => void;
  expensesActive: boolean;
  onExpenses?: () => void;
  buddyConfig: BuddyConfig | null;
}

// =====================================================
// SIDEBAR CONTENT
// =====================================================

function SidebarContent({
  user,
  onLogout,
  loggingOut,
  canCreateHousehold,
  onCreateHousehold,
  onNavigate,
  expensesActive,
  onExpenses,
  buddyConfig,
}: SidebarContentProps) {
  return (
    <Stack h="100%" gap={0}>
      {/* Branding */}
      <Box px={24} pt={28} pb={24}>
        <Title
          order={2}
          c="white"
          fz={27}
          fw={750}
          style={{
            letterSpacing: "-1px",
          }}
        >
          nomi.
        </Title>

        <Text mt={10} fz={12} c={SIDEBAR_MUTED}>
          Your everyday AI companion
        </Text>
      </Box>

      <Divider color="rgba(255,255,255,0.12)" />

      {/* Groups and navigation */}
      <ScrollArea
        style={{
          flex: 1,
          minHeight: 0,
        }}
        type="auto"
        scrollbarSize={5}
      >
        <Box pb={24}>
          <GroupSidebar onGroupSelect={onNavigate} showSelection={!expensesActive} />
          {onExpenses && (
            <Box px={14} mt={16}>
              <Divider mb={14} color="rgba(255,255,255,0.13)" />
              <UnstyledButton
                className={styles.expensesLink}
                aria-current={expensesActive ? "page" : undefined}
                onClick={onExpenses}
              >
                <WalletIcon size={22} weight={expensesActive ? "fill" : "regular"} />
                Expenses
              </UnstyledButton>
            </Box>
          )}

          {/* Create Household */}
          {canCreateHousehold && (
            <Box px={14} mt={16}>
              <UnstyledButton
                onClick={onCreateHousehold}
                style={{
                  width: "100%",
                  padding: "13px 14px",
                  borderRadius: 11,
                  background: "rgba(255,255,255,0.12)",
                  border: "1px solid rgba(255,255,255,0.18)",
                }}
              >
                <Group gap={12} wrap="nowrap">
                  <HouseLineIcon size={21} color="#FFFFFF" />

                  <Box
                    style={{
                      minWidth: 0,
                    }}
                  >
                    <Text c="white" fz={14} fw={600}>
                      Create Household
                    </Text>

                    <Text c={SIDEBAR_MUTED} fz={11}>
                      Set up your own home
                    </Text>
                  </Box>
                </Group>
              </UnstyledButton>
            </Box>
          )}
        </Box>
      </ScrollArea>

      {/* ============================================
          ACCOUNT SECTION
          Avatar | Name + Email | Sign out icon
          ============================================ */}

      <Divider color="rgba(255,255,255,0.13)" />

      <Box px={16} py={18}>
        <Group gap={11} wrap="nowrap" justify="space-between">
          {/* Buddy avatar - display only */}
          <BuddyUserAvatar config={buddyConfig} name={user.name} size={40} />

          {/* User information */}
          <Box
            style={{
              flex: 1,
              minWidth: 0,
            }}
          >
            <Text c="white" fw={650} fz={13} truncate>
              {user.name}
            </Text>

            <Text c={SIDEBAR_MUTED} fz={11} truncate>
              {user.email}
            </Text>
          </Box>

          {/* Sign out icon */}
          <UnstyledButton
            onClick={() => void onLogout()}
            disabled={loggingOut}
            aria-label="Sign out"
            title="Sign out"
            w={36}
            h={36}
            style={{
              flexShrink: 0,
              borderRadius: 9,
              display: "grid",
              placeItems: "center",
              color: "#E7F0E9",
              cursor: loggingOut ? "wait" : "pointer",
              opacity: loggingOut ? 0.5 : 1,
              transition: "background 150ms ease",
            }}
          >
            {loggingOut ? (
              <Loader size={17} color="white" />
            ) : (
              <SignOutIcon size={20} weight="regular" />
            )}
          </UnstyledButton>
        </Group>
      </Box>
    </Stack>
  );
}

// =====================================================
// DASHBOARD SHELL
// =====================================================

export function DashboardShell() {
  const router = useRouter();

  const searchParams = useSearchParams();

  const requestedGroupIdParam = searchParams.get("groupId");

  const requestedGroupId =
    requestedGroupIdParam &&
    /^\d+$/.test(requestedGroupIdParam) &&
    Number.isSafeInteger(Number(requestedGroupIdParam)) &&
    Number(requestedGroupIdParam) > 0
      ? Number(requestedGroupIdParam)
      : null;

  const [shopping, setShopping] = useState<Panel | null>(null);
  const [profileGroup, setProfileGroup] = useState<string | null>(null);

  const [user, setUser] = useState<AuthUser | null>(null);

  const [buddyConfig, setBuddyConfig] = useState<BuddyConfig | null>(null);

  const [checkingAuth, setCheckingAuth] = useState(true);

  const [loggingOut, setLoggingOut] = useState(false);

  const [drawerOpened, setDrawerOpened] = useState(false);

  const [canCreateHousehold, setCanCreateHousehold] = useState(false);

  const groups = useGroupStore((state) => state.groups);

  const activeGroupId = useGroupStore((state) => state.activeGroupId);

  const clearGroups = useGroupStore((state) => state.clearGroups);

  const activeGroup =
    groups.find((group) => group.id === activeGroupId) ?? null;

  // Prevent outdated membership requests
  // from overwriting newer results.
  const refreshVersionRef = useRef(0);

  // ===================================================
  // REFRESH GROUP MEMBERSHIPS
  // ===================================================

  const refreshMemberships = useCallback(
    async (preferredGroupId?: number | null) => {
      const version = ++refreshVersionRef.current;

      const myGroups = await getMyGroups();

      if (version !== refreshVersionRef.current) {
        return;
      }

      const hasMainHousehold = myGroups.some(
        (group) => group.is_default === true,
      );

      setCanCreateHousehold(!hasMainHousehold);

      const store = useGroupStore.getState();

      const currentActiveGroupId = store.activeGroupId;

      store.setGroups(myGroups);

      const preferred =
        preferredGroupId ?? requestedGroupId ?? currentActiveGroupId;

      if (
        preferred !== null &&
        myGroups.some((group) => Number(group.id) === Number(preferred))
      ) {
        store.setActiveGroupId(Number(preferred));
      } else if (myGroups.length > 0) {
        store.setActiveGroupId(Number(myGroups[0].id));
      } else {
        store.clearGroups();
      }

      return {
        myGroups,
        hasMainHousehold,
      };
    },
    [requestedGroupId],
  );

  // ===================================================
  // INITIAL AUTHENTICATION
  // ===================================================

  useEffect(() => {
    let active = true;

    const checkAuth = async () => {
      setCheckingAuth(true);

      try {
        const currentUser = await getLoggedInUser();

        if (!active) {
          return;
        }

        if (!currentUser) {
          clearGroups();

          router.replace("/login");

          return;
        }

        const result = await refreshMemberships(requestedGroupId);

        if (!active) {
          return;
        }

        setUser(currentUser);

        // Buddy is optional.
        // Do not block dashboard rendering
        // if the Buddy request fails.
        void getMyBuddy()
          .then((buddy) => {
            if (active) {
              setBuddyConfig(buddy.config);
            }
          })
          .catch((error) => {
            console.error("Unable to load Buddy avatar:", error);
          });

        // No household or groups:
        // redirect to onboarding.
        if (
          result &&
          result.myGroups.length === 0 &&
          !result.hasMainHousehold
        ) {
          router.replace("/onboarding");

          return;
        }
      } catch (error) {
        if (!active) {
          return;
        }

        notify.error({
          title: "Unable to load account",
          message: getApiError(error).message,
        });
      } finally {
        if (active) {
          setCheckingAuth(false);
        }
      }
    };

    void checkAuth();

    return () => {
      active = false;
    };
  }, [router, requestedGroupId, clearGroups, refreshMemberships]);

  // ===================================================
  // MEMBERSHIP CHANGE EVENTS
  // ===================================================

  useEffect(() => {
    const handleMembershipChange = () => {
      void refreshMemberships().catch((error) => {
        console.error("Unable to refresh memberships:", error);

        notify.error({
          title: "Unable to refresh groups",
          message: getApiError(error).message,
        });
      });
    };

    window.addEventListener("nomi:memberships-changed", handleMembershipChange);

    return () => {
      window.removeEventListener(
        "nomi:memberships-changed",
        handleMembershipChange,
      );
    };
  }, [refreshMemberships]);

  // ===================================================
  // REFRESH ON TAB VISIBILITY
  // ===================================================

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshMemberships().catch((error) => {
          console.error("Visibility membership refresh failed:", error);
        });
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [refreshMemberships]);

  // ===================================================
  // CLOSE PROFILE ON GROUP CHANGE
  // ===================================================

  // ===================================================
  // LOGOUT
  // ===================================================

  const handleLogout = async () => {
    if (loggingOut) {
      return;
    }

    setLoggingOut(true);

    try {
      await logoutUser();

      refreshVersionRef.current += 1;

      clearGroups();

      setCanCreateHousehold(false);

      setUser(null);

      setBuddyConfig(null);

      notify.success({
        title: "Signed out",
        message: "You've been signed out successfully.",
      });

      router.replace("/login");

      router.refresh();
    } catch (error) {
      notify.error({
        title: "Unable to sign out",
        message: getApiError(error).message,
      });
    } finally {
      setLoggingOut(false);
    }
  };

  // ===================================================
  // CREATE HOUSEHOLD
  // ===================================================

  const handleCreateHousehold = () => {
    setDrawerOpened(false);

    router.push("/onboarding/create-household");
  };

  // ===================================================
  // AUTH LOADING
  // ===================================================

  if (checkingAuth) {
    return (
      <Box
        mih="100dvh"
        bg={BACKGROUND}
        style={{
          display: "grid",
          placeItems: "center",
        }}
      >
        <Loader color={GREEN} size="md" aria-label="Loading" />
      </Box>
    );
  }

  // ===================================================
  // USER NOT AVAILABLE
  // ===================================================

  if (!user) {
    return (
      <Box
        mih="100dvh"
        bg={BACKGROUND}
        style={{
          display: "grid",
          placeItems: "center",
        }}
      >
        <Stack align="center" gap="md">
          <Text c={MUTED}>We couldn’t load your account.</Text>

          <Button color="dark" onClick={() => window.location.reload()}>
            Try again
          </Button>

          <Button
            variant="subtle"
            color="dark"
            onClick={() => router.replace("/login")}
          >
            Go to sign in
          </Button>
        </Stack>
      </Box>
    );
  }

  // ===================================================
  // DASHBOARD
  // ===================================================

  function openExpenses() {
    setShopping("Expenses");
    setDrawerOpened(false);
  }

  return (
    <Box
      h="100dvh"
      bg={BACKGROUND}
      style={{
        display: "flex",
        overflow: "hidden",
      }}
    >
      {/* Desktop sidebar */}
      <Box
        w={272}
        bg={GREEN}
        visibleFrom="md"
        style={{
          flexShrink: 0,
        }}
      >
        <SidebarContent
          expensesActive={shopping === "Expenses"}
          onExpenses={activeGroup ? openExpenses : undefined}
          onNavigate={() => setShopping(null)}
          user={user}
          onLogout={handleLogout}
          loggingOut={loggingOut}
          canCreateHousehold={canCreateHousehold}
          onCreateHousehold={handleCreateHousehold}
          buddyConfig={buddyConfig}
        />
      </Box>

      {/* Mobile sidebar */}
      <Drawer
        opened={drawerOpened}
        onClose={() => setDrawerOpened(false)}
        size={272}
        padding={0}
        withCloseButton={false}
        hiddenFrom="md"
        styles={{
          body: {
            height: "100%",
            padding: 0,
            background: GREEN,
          },
          content: {
            background: GREEN,
          },
        }}
      >
        <SidebarContent
          expensesActive={shopping === "Expenses"}
          onExpenses={activeGroup ? openExpenses : undefined}
          user={user}
          onLogout={handleLogout}
          loggingOut={loggingOut}
          canCreateHousehold={canCreateHousehold}
          onCreateHousehold={handleCreateHousehold}
          buddyConfig={buddyConfig}
          onNavigate={() => {
            setDrawerOpened(false);
            setShopping(null);
          }}
        />
      </Drawer>

      {/* Main workspace */}
      <Box
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Group header */}
        <Box
          component="header"
          w="100%"
          h={84}
          bg="#FFFFFF"
          px={{
            base: 14,
            sm: 24,
          }}
          style={{
            backgroundColor: "#FFFFFF",
            display: "flex",
            alignItems: "center",
            flexShrink: 0,
            borderBottom: "1px solid #E5E8E2",
            boxSizing: "border-box",
          }}
        >
          <Burger
            opened={drawerOpened}
            onClick={() => setDrawerOpened((previous) => !previous)}
            hiddenFrom="md"
            size="sm"
            mr={12}
            color={GREEN}
            aria-label="Toggle navigation"
          />

          {shopping === "Expenses" ? (
            <Group gap="sm">
              <WalletIcon size={26} color={GREEN} />
              <div>
                <Text fw={700}>Expenses</Text>
                <Text size="xs" c="dimmed">
                  Across all your groups
                </Text>
              </div>
            </Group>
          ) : (
            activeGroup && (
              <GroupHeader
                name={activeGroup.name}
                memberCount={getDisplayMemberCount(activeGroup.member_count)}
                onClick={() => setProfileGroup(String(activeGroupId))}
              />
            )
          )}
        </Box>
        {activeGroup ? (
          <>
            {shopping !== "Expenses" && (
              <nav className={styles.navigation} aria-label="Workspace">
                {(
                  [
                    ["Chat", ChatCircleDotsIcon],
                    ["Cart", ShoppingCartIcon],
                    ["Orders", ReceiptIcon],
                  ] as const
                ).map(([label, Icon]) => {
                  const selected = (shopping ?? "Chat") === label;
                  return (
                    <button
                      type="button"
                      key={label}
                      aria-pressed={selected}
                      onClick={() => setShopping(label === "Chat" ? null : label)}
                    >
                      <Icon size={21} weight={selected ? "fill" : "regular"} />
                      {label}
                    </button>
                  );
                })}
              </nav>
            )}
            {shopping === "Expenses" ? (
              <Expenses user={Number(user.id)} />
            ) : (
              shopping && (
                <Shopping
                  key={activeGroup.id}
                  group={Number(activeGroup.id)}
                  user={Number(user.id)}
                  name={activeGroup.name}
                  panel={shopping}
                  close={() => setShopping(null)}
                />
              )
            )}
            <Box
              style={{
                flex: 1,
                minHeight: 0,
                display: shopping ? "none" : "flex",
                flexDirection: "column",
              }}
            >
              <DashboardChat
                openShopping={setShopping}
                key={activeGroup.id}
                user={user}
                buddyConfig={buddyConfig}
              />
            </Box>
          </>
        ) : (
          <Box
            style={{
              flex: 1,
              display: "grid",
              placeItems: "center",
              padding: 24,
            }}
          >
            <Stack align="center" gap={12}>
              <Title order={3} c={TEXT}>
                Welcome to Nomi
              </Title>

              <Text c={MUTED} fz={13} ta="center">
                {canCreateHousehold
                  ? "Create a household or join a private group to start using Nomi."
                  : "Select a group from the sidebar to start a conversation."}
              </Text>

              {canCreateHousehold && (
                <Button
                  color="green"
                  leftSection={<HouseLineIcon size={18} />}
                  onClick={handleCreateHousehold}
                >
                  Create Household
                </Button>
              )}
            </Stack>
          </Box>
        )}
      </Box>

      {/* Group profile */}
      <GroupProfileDrawer
        opened={profileGroup === String(activeGroupId) && !!activeGroup}
        onClose={() => setProfileGroup(null)}
        group={activeGroup}
        currentUserId={Number(user.id)}
      />
    </Box>
  );
}
