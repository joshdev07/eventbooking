/**
 * Native: a local notification in the phone's notification bar (like a finished download). No push
 * service, no server. The first time, Android 13+ / iOS ask once for permission; if it is refused,
 * nothing is shown (the page still shows its own message).
 */
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

const CHANNEL = 'downloads';
let ready: Promise<boolean> | null = null;

async function setup(): Promise<boolean> {
  Notifications.setNotificationHandler({
    // Also show it while the app is open (that is when downloads happen).
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
  // Android: the channel must exist before the permission prompt can appear.
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Downloads', importance: Notifications.AndroidImportance.DEFAULT });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function notifyDone(title: string, body: string): Promise<void> {
  try {
    ready ??= setup().catch(() => {
      ready = null; // try again next time
      return false;
    });
    if (!(await ready)) return;
    await Notifications.scheduleNotificationAsync({
      content: { title, body },
      trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
    });
  } catch {
    /* a missing notification must never break the download */
  }
}
