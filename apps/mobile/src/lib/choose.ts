import { ActionSheetIOS, Alert, Platform } from "react-native";

export interface Choice {
  label: string;
  destructive?: boolean;
  run(): void;
}

/** A native choice list: the iOS action sheet, or an alert with buttons on Android. */
export function choose(title: string, options: Choice[]): void {
  if (Platform.OS === "ios") {
    const labels = [...options.map((o) => o.label), "Cancel"];
    const destructiveButtonIndex = options.map((o, i) => (o.destructive ? i : -1)).filter((i) => i >= 0);
    ActionSheetIOS.showActionSheetWithOptions({ title, options: labels, cancelButtonIndex: labels.length - 1, destructiveButtonIndex }, (i) => options[i]?.run());
    return;
  }
  Alert.alert(title, undefined, [...options.map((o) => ({ text: o.label, style: o.destructive ? ("destructive" as const) : ("default" as const), onPress: o.run })), { text: "Cancel", style: "cancel" as const }]);
}
