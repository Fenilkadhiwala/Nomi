"use client";

import { useState } from "react";
import {
  Button,
  Group,
  Modal,
  Stack,
  Text,
  type ButtonProps,
} from "@mantine/core";
import { GREEN, MUTED } from "@/src/utils/constants";

type Props = ButtonProps & {
  children: React.ReactNode;
  heading: string;
  description: string;
  confirmLabel: string;
  dismissLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
};

export function ConfirmButton({
  heading,
  description,
  confirmLabel,
  dismissLabel = "Cancel",
  destructive,
  onConfirm,
  children,
  disabled,
  ...button
}: Props) {
  const [opened, setOpened] = useState(false);
  const close = () => setOpened(false);
  return (
    <>
      <Button
        {...button}
        type="button"
        disabled={disabled}
        onClick={() => setOpened(true)}
        aria-haspopup="dialog"
      >
        {children}
      </Button>
      <Modal
        opened={opened}
        onClose={close}
        centered
        radius="lg"
        zIndex={400}
        closeButtonProps={{ "aria-label": "Dismiss confirmation" }}
        title={heading}
      >
        <Stack gap="md">
          <Text fz={13} c={MUTED} lh={1.6} style={{ overflowWrap: "anywhere" }}>
            {description}
          </Text>
          <Group justify="flex-end">
            <Button
              type="button"
              data-autofocus
              variant="default"
              onClick={close}
            >
              {dismissLabel}
            </Button>
            <Button
              type="button"
              color={destructive ? "red" : GREEN}
              disabled={disabled}
              onClick={() => {
                close();
                onConfirm();
              }}
            >
              {confirmLabel}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
