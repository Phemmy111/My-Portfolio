import React from "react";
import BackToStoreAdminButton from "@/components/BackToStoreAdminButton";

export default function ControlRoomLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {children}
      <BackToStoreAdminButton />
    </>
  );
}
