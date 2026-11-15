"use client";

import {
  Box,
  Button,
  Divider,
  Group,
  Loader,
  Select,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";

import {
  ArrowLeftIcon,
  ArrowCounterClockwiseIcon,
} from "@phosphor-icons/react";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import {
  BUDDY_ACCESSORIES,
  BUDDY_COLORS,
  type BuddyColor,
  type BuddyEyes,
  type BuddyMouth,
} from "./buddy-config";

import {
  DEFAULT_BUDDY_CONFIG,
  type BuddyConfig,
} from "@/src/lib/buddy/buddy-schema";

import { getMyBuddy, saveMyBuddy, type Buddy } from "@/src/lib/buddy/buddy-api";

import { BuddyAvatar } from "./BuddyAvatar";
import { notify } from "@/src/lib/notifications/notifications";
import { GREEN, MUTED } from "@/src/utils/constants";

const TEXT = "#202923";
const BORDER = "#E4E8E3";

const EYES: {
  value: BuddyEyes;
  label: string;
}[] = [
  { value: "round", label: "Round" },
  { value: "happy", label: "Happy" },
  { value: "sleepy", label: "Sleepy" },
];

const MOUTHS: {
  value: BuddyMouth;
  label: string;
}[] = [
  { value: "smile", label: "Smile" },
  { value: "open", label: "Open" },
  { value: "neutral", label: "Neutral" },
];

function isSameConfig(a: BuddyConfig, b: BuddyConfig): boolean {
  return (
    a.color === b.color &&
    a.eyes === b.eyes &&
    a.mouth === b.mouth &&
    a.accessory === b.accessory
  );
}

type BuddyWithSetup = Buddy & {
  setupCompletedAt?: string | null;
};

interface BuddyPlaygroundProps {
  setupMode?: boolean;
  setupDestination?: string;
}

function getSafeSetupDestination(destination: string): string {
  if (/^\/invite\/[a-f0-9]{64}$/i.test(destination)) {
    return destination;
  }

  return "/dashboard";
}

export function BuddyPlayground({
  setupMode = false,
  setupDestination = "/dashboard",
}: BuddyPlaygroundProps) {
  const router = useRouter();

  const [buddy, setBuddy] = useState<BuddyWithSetup | null>(null);

  const [config, setConfig] = useState<BuddyConfig>({
    ...DEFAULT_BUDDY_CONFIG,
  });

  const [savedConfig, setSavedConfig] = useState<BuddyConfig>({
    ...DEFAULT_BUDDY_CONFIG,
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const configRef = useRef(config);
  configRef.current = config;

  const hasChanges = !isSameConfig(config, savedConfig);

  const destination = getSafeSetupDestination(setupDestination);

  // ============================================
  // LOAD USER BUDDY
  // ============================================

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        setLoading(true);
        setError(null);

        const result = (await getMyBuddy()) as BuddyWithSetup;

        if (!active) return;

        // A user who already completed setup
        // should not see onboarding again.
        if (setupMode && result.setupCompletedAt) {
          router.replace(destination);
          return;
        }

        setBuddy(result);
        setConfig(result.config);
        setSavedConfig(result.config);
      } catch (err) {
        if (!active) return;

        setError(
          err instanceof Error ? err.message : "Unable to load your Buddy.",
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [router, setupMode, destination]);

  // ============================================
  // UPDATE APPEARANCE
  // ============================================

  const updateConfig = (changes: Partial<BuddyConfig>) => {
    if (saving) return;

    setConfig((previous) => ({
      ...previous,
      ...changes,
    }));
  };

  // ============================================
  // RESET CHANGES
  // ============================================

  const resetChanges = () => {
    if (saving) return;

    setConfig({
      ...savedConfig,
    });
  };

  // ============================================
  // RANDOMIZE APPEARANCE
  // ============================================

  const randomize = () => {
    if (saving) return;

    const colors = Object.keys(BUDDY_COLORS) as BuddyColor[];

    const pick = <T,>(values: readonly T[]): T => {
      return values[Math.floor(Math.random() * values.length)];
    };

    setConfig({
      color: pick(colors),
      eyes: pick(EYES).value,
      mouth: pick(MOUTHS).value,
      accessory: pick(BUDDY_ACCESSORIES).value,
    });
  };

  // ============================================
  // SAVE BUDDY
  // ============================================

  const handleSave = async () => {
    if (saving || loading || error || (!setupMode && !hasChanges)) {
      return;
    }

    const snapshot: BuddyConfig = {
      ...config,
    };

    setSaving(true);

    try {
      const result = (await saveMyBuddy(snapshot)) as BuddyWithSetup;

      setBuddy(result);
      setSavedConfig(result.config);

      // Avoid overwriting any changes made
      // while the save request was running.
      if (isSameConfig(configRef.current, snapshot)) {
        setConfig(result.config);
      }

      // First-time onboarding:
      // save Buddy, then continue.
      if (setupMode) {
        router.replace(destination);
        router.refresh();
        return;
      }

      // Existing Buddy customization.
      notify.success({
        title: "Changes saved",
        message: "Your Buddy has been updated.",
      });
    } catch (err) {
      notify.error({
        title: "Unable to save Buddy",
        message: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  // ============================================
  // LOADING STATE
  // ============================================

  if (loading) {
    return (
      <Box
        mih={420}
        style={{
          display: "grid",
          placeItems: "center",
        }}
      >
        <Loader size="sm" color="green" />
      </Box>
    );
  }

  // ============================================
  // ERROR STATE
  // ============================================

  if (error) {
    return (
      <Stack align="center" justify="center" mih={360} gap="md">
        <Text fw={600} c={TEXT}>
          Unable to load your Buddy
        </Text>

        <Text c={MUTED} size="sm" ta="center">
          {error}
        </Text>

        <Button color="green" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </Stack>
    );
  }

  // ============================================
  // MAIN PLAYGROUND
  // ============================================

  return (
    <Stack gap={0}>
      {/* Back navigation */}
      {!setupMode && (
        <UnstyledButton
          onClick={() => router.push("/dashboard")}
          mb={28}
          style={{
            alignSelf: "flex-start",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            color: MUTED,
          }}
        >
          <ArrowLeftIcon size={16} />

          <Text size="sm" fw={500}>
            Back to dashboard
          </Text>
        </UnstyledButton>
      )}

      {/* Page heading */}
      <Group justify="space-between" align="flex-start" mb={32}>
        <Box>
          <Title
            order={1}
            fz={{
              base: 27,
              sm: 34,
            }}
            fw={750}
            c={TEXT}
            style={{
              letterSpacing: "-1.2px",
            }}
          >
            {setupMode ? "Meet your Buddy" : "Your Buddy"}
          </Title>

          <Text c={MUTED} fz={14} mt={6}>
            {setupMode
              ? "Choose your companion before getting started with Nomi."
              : "Customize your companion."}
          </Text>
        </Box>

        <Text fz={12} fw={600} c={GREEN} mt={10}>
          Level {buddy?.level ?? 1}
        </Text>
      </Group>

      {/* Main layout */}
      <Box
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
          gap: 40,
          alignItems: "start",
        }}
      >
        {/* =====================================
            BUDDY PREVIEW
           ===================================== */}

        <Box>
          <Box
            style={{
              border: `1px solid ${BORDER}`,
              borderRadius: 16,
              minHeight: 360,
              background: "#F8FAF8",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              padding: 24,
            }}
          >
            <BuddyAvatar config={config} size={250} />

            <Text fw={650} fz={16} c={TEXT} mt={10}>
              {buddy?.name || "Your Buddy"}
            </Text>

            <Text c={MUTED} fz={12} mt={5}>
              Level {buddy?.level ?? 1}
              {" · "}
              {buddy?.xp ?? 0} XP
            </Text>
          </Box>

          <Group justify="center" mt={18}>
            <Button
              variant="subtle"
              color="gray"
              size="sm"
              fw={500}
              onClick={randomize}
              disabled={saving}
            >
              Randomize appearance
            </Button>
          </Group>
        </Box>

        {/* =====================================
            CUSTOMIZATION OPTIONS
           ===================================== */}

        <Stack gap={26}>
          <Box>
            <Title order={3} fz={18} fw={650} c={TEXT}>
              Appearance
            </Title>

            <Text fz={13} c={MUTED} mt={5}>
              Choose how your Buddy looks.
            </Text>
          </Box>

          <Divider color={BORDER} />

          {/* COLOR SELECTION */}
          <Stack gap={14}>
            <Text fw={600} fz={13} c={TEXT}>
              Color
            </Text>

            <Group gap={12}>
              {(Object.keys(BUDDY_COLORS) as BuddyColor[]).map((color) => {
                const selected = config.color === color;

                return (
                  <UnstyledButton
                    key={color}
                    aria-label={`Select ${color}`}
                    aria-pressed={selected}
                    onClick={() =>
                      updateConfig({
                        color,
                      })
                    }
                    disabled={saving}
                    w={36}
                    h={36}
                    style={{
                      borderRadius: "50%",
                      backgroundColor: BUDDY_COLORS[color],
                      border: "3px solid white",
                      boxShadow: selected
                        ? `0 0 0 2px ${GREEN}`
                        : "0 0 0 1px #DCE3DC",
                      transition: "box-shadow 150ms ease",
                    }}
                  />
                );
              })}
            </Group>
          </Stack>

          {/* EYE SELECTION */}
          <Select
            label="Eyes"
            value={config.eyes}
            data={EYES}
            allowDeselect={false}
            radius="md"
            size="md"
            disabled={saving}
            onChange={(value) => {
              if (value) {
                updateConfig({
                  eyes: value as BuddyEyes,
                });
              }
            }}
          />

          {/* MOUTH SELECTION */}
          <Select
            label="Mouth"
            value={config.mouth}
            data={MOUTHS}
            allowDeselect={false}
            radius="md"
            size="md"
            disabled={saving}
            onChange={(value) => {
              if (value) {
                updateConfig({
                  mouth: value as BuddyMouth,
                });
              }
            }}
          />

          {/* ACCESSORY SELECTION */}
          <Select
            label="Accessory"
            value={config.accessory}
            data={BUDDY_ACCESSORIES}
            allowDeselect={false}
            radius="md"
            size="md"
            disabled={saving}
            onChange={(value) => {
              if (value) {
                updateConfig({
                  accessory: value as BuddyConfig["accessory"],
                });
              }
            }}
          />

          <Divider color={BORDER} mt={4} />

          {/* =====================================
              SAVE / CONTINUE
             ===================================== */}

          <Group justify="space-between" align="center" gap="md">
            <Text fz={12} c={MUTED}>
              {setupMode
                ? "Your Buddy is ready when you are."
                : hasChanges
                  ? "Unsaved changes"
                  : "All changes saved"}
            </Text>

            <Group gap="sm">
              {hasChanges && (
                <Button
                  variant="subtle"
                  color="gray"
                  size="sm"
                  leftSection={<ArrowCounterClockwiseIcon size={15} />}
                  disabled={saving}
                  onClick={resetChanges}
                >
                  Reset
                </Button>
              )}

              <Button
                color="green"
                radius="md"
                size="md"
                px={28}
                loading={saving}
                disabled={!setupMode && !hasChanges}
                onClick={() => void handleSave()}
              >
                {setupMode ? "Continue to dashboard" : "Save changes"}
              </Button>
            </Group>
          </Group>
        </Stack>
      </Box>
    </Stack>
  );
}
