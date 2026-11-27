// Bottom sheet used for Suggestions, Tabs, Trail and Settings.
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { colors, ui } from "../theme";
import Button from "./Button";

// blur: the screen behind is blurred (a card's preview). Android without a
// blur target gets expo-blur's dark see-through layer instead.
export default function Sheet({ visible, title, kicker, onClose, children, scroll = true, blur = false }) {
  const Body = scroll ? ScrollView : View;
  // Clear of the home indicator and Android's navigation buttons.
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {/* The sheet rises above the keyboard, so a field in it stays in view
          (renaming a trail). Android resizes the window itself. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {blur ? <BlurView intensity={30} tint="dark" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }} /> : null}
      <Pressable style={{ flex: 1, backgroundColor: blur ? "transparent" : "rgba(0,0,0,0.4)" }} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      <View style={{ maxHeight: "82%", backgroundColor: colors.bg2, borderTopLeftRadius: 14, borderTopRightRadius: 14, borderTopWidth: 1, borderColor: colors.line }}>
        {/* A long title wraps (3 lines at most); Close keeps its place. */}
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 14, paddingBottom: 6 }}>
          <View style={{ flex: 1 }}>
            {kicker ? <Text style={[ui.kicker, { marginTop: 0 }]}>{kicker}</Text> : null}
            <Text style={ui.title} accessibilityRole="header" numberOfLines={3}>{title}</Text>
          </View>
          <View style={{ flexShrink: 0 }}>
            <Button label="Close" onPress={onClose} small />
          </View>
        </View>
        <Body style={{ paddingHorizontal: 14 }} contentContainerStyle={{ paddingBottom: 30 + insets.bottom }} keyboardShouldPersistTaps="handled">
          {children}
        </Body>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
