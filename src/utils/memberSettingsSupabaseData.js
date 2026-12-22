import { apiRequest } from "../lib/apiClient";

export const DEFAULT_MEMBER_SETTINGS = {
  weeklyReport: true,
  classReminders: true,
  workoutTips: false,
  accountAlerts: true,
};

function mapSettings(row) {
  return {
    weeklyReport: row?.weeklyReport ?? DEFAULT_MEMBER_SETTINGS.weeklyReport,
    classReminders: row?.classReminders ?? DEFAULT_MEMBER_SETTINGS.classReminders,
    workoutTips: row?.workoutTips ?? DEFAULT_MEMBER_SETTINGS.workoutTips,
    accountAlerts: row?.accountAlerts ?? DEFAULT_MEMBER_SETTINGS.accountAlerts,
  };
}

export async function fetchCurrentMemberSettings() {
  const data = await apiRequest("/member/settings");
  return mapSettings(data?.settings);
}

export async function saveCurrentMemberSettings(settings) {
  const data = await apiRequest("/member/settings", {
    method: "PUT",
    body: {
      weeklyReport: Boolean(settings.weeklyReport),
      classReminders: Boolean(settings.classReminders),
      workoutTips: Boolean(settings.workoutTips),
      accountAlerts: Boolean(settings.accountAlerts),
    },
  });

  return mapSettings(data?.settings);
}
