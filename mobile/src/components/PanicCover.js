// The panic page on the phone (B149): plain on purpose, nothing about what
// was open. A Modal, so it covers sheets that are open too.
import { Modal, Pressable, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { colors, TAP } from "../theme";

export default function PanicCover({ visible, message, onUnlock }) {
  return (
    <Modal visible={visible} animationType="none" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={onUnlock}>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", padding: 24 }} accessibilityLabel="NODE">
        <Text style={{ color: colors.text, fontSize: 28, fontWeight: "700", letterSpacing: 4 }}>NODE</Text>
        {message ? <Text style={{ color: colors.mute, marginTop: 16, textAlign: "center" }} accessibilityLiveRegion="polite">{message}</Text> : null}
        <Pressable
          onPress={onUnlock}
          accessibilityRole="button"
          accessibilityLabel="Unlock"
          style={{ marginTop: 32, minHeight: TAP, paddingHorizontal: 20, justifyContent: "center", borderWidth: 1, borderColor: colors.line, borderRadius: 4 }}
        >
          <Text style={{ color: colors.mute }}>Unlock</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
