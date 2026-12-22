# Mobile guide

How we build iOS and Android apps with Expo, React Native, Expo Router, TanStack Query, Zustand, React Hook Form and Zod. Read this file and [API_CONTRACT.md](../docs/API_CONTRACT.md) before writing code.

Code blocks that start with `// file:` are real files: copy them to that path. They were type-checked and bundled together on Expo SDK 58, React Native 0.88 and React 19.3 in December 2026.

Expo renames and removes APIs in every SDK. Read <https://docs.expo.dev/llms.txt> and the docs of your SDK version instead of relying on memory.

## 1. Start a project

The whole setup, step by step, is in [HOW_TO_USE.md](../docs/HOW_TO_USE.md).

```bash
pnpm create expo-app@latest mobile --yes
cd mobile
npx expo install @tanstack/react-query zustand zod react-hook-form @hookform/resolvers axios \
  expo-secure-store @react-native-community/netinfo @shopify/flash-list phosphor-react-native react-native-svg
```

1. Fill in the design brief in section 2 of [FRONTEND.md](../frontend/FRONTEND.md). Web and mobile share one brief.
2. Run `pnpm reset-project` to remove the sample screens, then delete `src/app/index.tsx`. It has the same route as `src/app/(app)/index.tsx`.
3. Copy the shared client code from section 5 of the contract, then the files from this guide.
4. Set `EXPO_PUBLIC_API_URL` in `.env`. In development use port 3000, the web app's dev server, which passes `/api` on. The API accepts connections only from your own computer. On a real phone use your computer's network address, not `localhost`.
5. Create a `CLAUDE.md` that imports `AGENTS.md`, this guide, `API_CONTRACT.md` and `SECURITY.md`.

Always add packages with `npx expo install`, never `pnpm add`. It picks the version that matches the SDK.

## 2. Folder structure

The same shape as the web app, so people can move between the two.

```text
src/
  app/                      routes only (Expo Router)
    _layout.tsx               providers and the sign-in guard
    sign-in.tsx
    (app)/_layout.tsx         tabs
    (app)/index.tsx
  features/
    projects/
      project.schemas.ts      same file as on the web
      project.service.ts      same file as on the web
      components/
  components/ui/            Screen, Text, Button, TextField, states, toast
  hooks/api/                same files as on the web
  lib/api/                  contract types (same) and client (mobile only)
  stores/                   Zustand stores
  theme/                    tokens
```

- A route file renders one feature component and passes it the URL parameters.
- Imports go one way: `app` → `features` → `components`, `hooks`, `lib`.
- Never edit `ios/` or `android/` by hand. Configure them in `app.json` and config plugins; Expo generates the folders.
- Small platform differences use `Platform.select`. Large ones use `name.ios.tsx` and `name.android.tsx`.

## 3. Interface rules

The rules in section 3 of [FRONTEND.md](../frontend/FRONTEND.md) apply. In addition:

- **Follow each platform.** Use native tabs, native stack headers, native sheets and the system back gesture. Do not draw your own navigation bar.
- **Reach.** Main actions sit in the lower half of the screen. Touch targets are at least 48 × 48.
- **One main action per screen.** Put the rest in a menu or a sheet.
- **Lists are full width.** Do not wrap every row in a floating rounded card; use separators and space.
- **Text scales.** Use the `Text` component and never set `allowFontScaling={false}`. Check screens at the largest system font size.
- **Dark mode** comes from the tokens. No colour literals in components.
- **Images** use `expo-image` with a fixed aspect ratio and a `placeholder` blurhash.
- **Icons** use `phosphor-react-native`, with the same weights and sizes as the web.
- **Motion** runs on the UI thread with Reanimated: 150 to 250 ms, only `transform` and `opacity`, and off when `useReducedMotion()` is true.
- **Haptics** only confirm something meaningful, such as a completed payment.

```ts
// file: src/theme/tokens.ts
import { useColorScheme } from "react-native";

// Replace every value with the colours from the design brief.
const light = {
  background: "#ffffff",
  surface: "#f4f4f2",
  text: "#1b1c1a",
  textMuted: "#5f625c",
  border: "#dcddd8",
  accent: "#1f5c3d",
  onAccent: "#ffffff",
  danger: "#a8261c",
};

const dark: typeof light = {
  background: "#131412",
  surface: "#1e201d",
  text: "#eeefeb",
  textMuted: "#a5a8a1",
  border: "#343631",
  accent: "#8fcfab",
  onAccent: "#0c2417",
  danger: "#f0968e",
};

export type ColorName = keyof typeof light;

export function useColors() {
  return useColorScheme() === "dark" ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 40 } as const;
export const radius = 8;

export const type = {
  title: { fontSize: 28, lineHeight: 34, fontWeight: "700" },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: "600" },
  body: { fontSize: 16, lineHeight: 24, fontWeight: "400" },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: "400" },
} as const;
```

```tsx
// file: src/components/ui/text.tsx
import { Text as NativeText, type TextProps as NativeTextProps } from "react-native";

import { type ColorName, type as typography, useColors } from "@/theme/tokens";

interface TextProps extends NativeTextProps {
  variant?: keyof typeof typography;
  color?: ColorName;
}

export function Text({ variant = "body", color = "text", style, ...props }: TextProps) {
  const colors = useColors();
  const isHeading = variant === "title" || variant === "heading";
  return (
    <NativeText
      accessibilityRole={isHeading ? "header" : undefined}
      {...props}
      style={[typography[variant], { color: colors[color] }, style]}
    />
  );
}
```

```tsx
// file: src/components/ui/button.tsx
import { ActivityIndicator, Pressable, StyleSheet } from "react-native";

import { radius, space, useColors } from "@/theme/tokens";

import { Text } from "./text";

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary";
  isPending?: boolean;
  isDisabled?: boolean;
}

export function Button({ title, onPress, variant = "primary", isPending = false, isDisabled = false }: ButtonProps) {
  const colors = useColors();
  const isPrimary = variant === "primary";
  const isBlocked = isDisabled || isPending;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isBlocked, busy: isPending }}
      disabled={isBlocked}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: isPrimary ? colors.accent : "transparent",
          borderColor: isPrimary ? colors.accent : colors.border,
          opacity: isDisabled ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}
    >
      <Text variant="heading" color={isPrimary ? "onAccent" : "text"} style={isPending && styles.hidden}>
        {title}
      </Text>
      {isPending && (
        <ActivityIndicator style={StyleSheet.absoluteFill} color={isPrimary ? colors.onAccent : colors.text} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  hidden: { opacity: 0 },
});
```

```tsx
// file: src/components/ui/text-field.tsx
import { type Control, type FieldPath, type FieldValues, useController } from "react-hook-form";
import { StyleSheet, TextInput, type TextInputProps, View } from "react-native";

import { radius, space, type as typography, useColors } from "@/theme/tokens";

import { Text } from "./text";

interface TextFieldProps<TValues extends FieldValues> extends Omit<TextInputProps, "value" | "onChangeText" | "onBlur"> {
  control: Control<TValues>;
  name: FieldPath<TValues>;
  label: string;
}

export function TextField<TValues extends FieldValues>({ control, name, label, ...props }: TextFieldProps<TValues>) {
  const colors = useColors();
  const {
    field: { ref, value, onChange, onBlur },
    fieldState,
  } = useController({ control, name });

  return (
    <View style={styles.field}>
      <Text variant="caption">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
        {...props}
        ref={ref}
        value={value}
        onChangeText={onChange}
        onBlur={onBlur}
        style={[
          typography.body,
          styles.input,
          { color: colors.text, borderColor: fieldState.error ? colors.danger : colors.border },
        ]}
      />
      {fieldState.error && (
        <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
          {fieldState.error.message}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius, paddingHorizontal: space.md, paddingVertical: space.sm },
});
```

```tsx
// file: src/components/ui/state-message.tsx
import { StyleSheet, View } from "react-native";

import { space } from "@/theme/tokens";

import { Button } from "./button";
import { Text } from "./text";

interface StateMessageProps {
  title: string;
  description: string;
  action?: { title: string; onPress: () => void };
}

/** Empty lists and failed loads. */
export function StateMessage({ title, description, action }: StateMessageProps) {
  return (
    <View style={styles.container}>
      <Text variant="heading">{title}</Text>
      <Text color="textMuted">{description}</Text>
      {action && <Button variant="secondary" title={action.title} onPress={action.onPress} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: space.md, paddingVertical: space.xl, gap: space.sm, alignItems: "flex-start" },
});
```

## 4. Toast

```ts
// file: src/lib/notify.ts
import { create } from "zustand";

interface Toast {
  id: number;
  tone: "success" | "error";
  message: string;
}

export const useToastStore = create<{ toast: Toast | null }>()(() => ({ toast: null }));

const show = (tone: Toast["tone"]) => (message: string) =>
  useToastStore.setState(({ toast }) => ({ toast: { id: (toast?.id ?? 0) + 1, tone, message } }));

export const notify = { success: show("success"), error: show("error") };
```

```tsx
// file: src/components/ui/toast-host.tsx
import { useEffect } from "react";
import { AccessibilityInfo, Pressable, StyleSheet } from "react-native";
import Animated, { FadeInDown, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useToastStore } from "@/lib/notify";
import { radius, space, useColors } from "@/theme/tokens";

import { Text } from "./text";

const hide = () => useToastStore.setState({ toast: null });

export function ToastHost() {
  const toast = useToastStore((state) => state.toast);
  const insets = useSafeAreaInsets();
  const colors = useColors();

  useEffect(() => {
    if (!toast) return;
    AccessibilityInfo.announceForAccessibility(toast.message);
    const timer = setTimeout(hide, toast.tone === "error" ? 6000 : 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  return (
    <Animated.View
      key={toast.id}
      entering={FadeInDown.duration(200)}
      exiting={FadeOut.duration(150)}
      style={[styles.toast, { bottom: insets.bottom + 64, backgroundColor: colors.text }]}
    >
      <Pressable onPress={hide} style={styles.content}>
        <Text color="background">{toast.message}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: { position: "absolute", left: space.md, right: space.md, borderRadius: radius },
  content: { padding: space.md },
});
```

## 5. Session and API client

The access token stays in memory. The refresh token goes to the device keychain through `expo-secure-store`. **Never** store tokens in AsyncStorage, which is not encrypted.

```ts
// file: src/stores/session-store.ts
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

const REFRESH_TOKEN_KEY = "refresh-token";

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

interface SessionState {
  status: "loading" | "signedOut" | "signedIn";
  accessToken: string | null;
  refreshToken: string | null;
  /** Call once when the app starts. */
  restore: () => Promise<void>;
  signIn: (tokens: TokenPair) => Promise<void>;
  signOut: () => Promise<void>;
}

export const useSessionStore = create<SessionState>()((set) => ({
  status: "loading",
  accessToken: null,
  refreshToken: null,

  restore: async () => {
    // A keychain that cannot be read, for example after a restore to a new phone, means signing in again.
    const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY).catch(() => null);
    set({ refreshToken, status: refreshToken ? "signedIn" : "signedOut" });
  },

  signIn: async ({ accessToken, refreshToken }) => {
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
    set({ accessToken, refreshToken, status: "signedIn" });
  },

  signOut: async () => {
    set({ accessToken: null, refreshToken: null, status: "signedOut" });
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  },
}));
```

```ts
// file: src/lib/api/client.ts
import { create, type InternalAxiosRequestConfig, isAxiosError } from "axios";

import { API } from "@/config/api-endpoints";
import { type TokenPair, useSessionStore } from "@/stores/session-store";

import { createApiRequest } from "./contract";

const settings = {
  baseURL: `${process.env.EXPO_PUBLIC_API_URL}/api/v1`,
  timeout: 15_000,
  paramsSerializer: { indexes: null }, // status=active&status=paused
};
const http = create(settings);
const refreshHttp = create(settings); // no interceptors, so a refresh cannot trigger another refresh

let refreshing: Promise<string> | null = null;

/** Many requests can fail at once, but a refresh token works only once. So they all share one refresh. */
function refreshAccessToken() {
  refreshing ??= requestNewTokens().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function requestNewTokens() {
  const { refreshToken, signIn, signOut } = useSessionStore.getState();
  try {
    const response = await refreshHttp.post<{ data: TokenPair }>(API.auth.refresh, { refreshToken });
    await signIn(response.data.data);
    return response.data.data.accessToken;
  } catch (error) {
    // Sign out only when the server refuses the token. Being offline is not a reason.
    if (isAxiosError(error) && error.response?.status === 401) await signOut();
    throw error;
  }
}

type RetriableConfig = InternalAxiosRequestConfig & { isRetry?: boolean };

http.interceptors.request.use(async (config) => {
  const { accessToken, refreshToken } = useSessionStore.getState();
  // After a cold start there is a refresh token but no access token yet.
  const token = accessToken ?? (refreshToken ? await refreshAccessToken() : null);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

http.interceptors.response.use(undefined, async (error: unknown) => {
  if (!isAxiosError(error) || error.response?.status !== 401) throw error;
  const config = error.config as RetriableConfig | undefined;
  const { accessToken, refreshToken } = useSessionStore.getState();
  if (!config || config.isRetry || !refreshToken) throw error;

  config.isRetry = true;
  // Another request may have refreshed the token while this one was on its way.
  const isStale = config.headers.Authorization !== `Bearer ${accessToken}`;
  if (!isStale) await refreshAccessToken();
  return http.request(config);
});

export const apiRequest = createApiRequest(http);
```

```tsx
// file: src/providers/app-providers.tsx
import NetInfo from "@react-native-community/netinfo";
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useEffect } from "react";
import { AppState } from "react-native";

import { ToastHost } from "@/components/ui/toast-host";
import { ApiError } from "@/lib/api/contract";
import { useSessionStore } from "@/stores/session-store";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failures, error) => failures < 2 && error instanceof ApiError && error.isRetryable,
    },
  },
});

// Pause queries while offline, and refresh stale data when the app returns to the front.
onlineManager.setEventListener((setOnline) => NetInfo.addEventListener((state) => setOnline(state.isConnected !== false)));

export function AppProviders({ children }: { children: ReactNode }) {
  useEffect(() => {
    const appState = AppState.addEventListener("change", (status) => focusManager.setFocused(status === "active"));
    // The next user must never see cached data of the previous one.
    const unsubscribe = useSessionStore.subscribe((session) => {
      if (session.status === "signedOut") queryClient.clear();
    });
    return () => {
      appState.remove();
      unsubscribe();
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <ToastHost />
    </QueryClientProvider>
  );
}
```

```tsx
// file: src/app/_layout.tsx
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";

import { AppProviders } from "@/providers/app-providers";
import { useSessionStore } from "@/stores/session-store";

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const status = useSessionStore((state) => state.status);

  useEffect(() => {
    void useSessionStore.getState().restore();
  }, []);

  useEffect(() => {
    if (status !== "loading") SplashScreen.hide();
  }, [status]);

  if (status === "loading") return null;
  return (
    <AppProviders>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={status === "signedIn"}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={status === "signedOut"}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
      </Stack>
    </AppProviders>
  );
}
```

Hiding a screen is not access control. The API checks every request.

## 6. Two complete screens

```tsx
// file: src/app/sign-in.tsx
import { SignInScreen } from "@/features/auth/components/sign-in-screen";

export default SignInScreen;
```

```tsx
// file: src/features/auth/components/sign-in-screen.tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { API } from "@/config/api-endpoints";
import { usePostData } from "@/hooks/api/use-post";
import { type TokenPair, useSessionStore } from "@/stores/session-store";
import { space, useColors } from "@/theme/tokens";

const signInSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});
type SignInValues = z.infer<typeof signInSchema>;

const tokenPairSchema = z.object({ accessToken: z.string(), refreshToken: z.string() });

export function SignInScreen() {
  const colors = useColors();
  const form = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: "", password: "" },
  });
  const signIn = usePostData<TokenPair, SignInValues>({
    url: API.auth.token,
    schema: tokenPairSchema,
    isShowSuccessMessage: false,
    onSuccess: (tokens) => void useSessionStore.getState().signIn(tokens),
  });
  const handleSubmit = form.handleSubmit((values) => signIn.mutate(values));

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text variant="title">Sign in</Text>
          <TextField
            control={form.control}
            name="email"
            label="Email"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="username"
          />
          <TextField
            control={form.control}
            name="password"
            label="Password"
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            onSubmitEditing={() => void handleSubmit()}
          />
          <Button title="Sign in" isPending={signIn.isPending} onPress={() => void handleSubmit()} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "flex-end", padding: space.md, gap: space.md },
});
```

```tsx
// file: src/app/(app)/_layout.tsx
import { Stack } from "expo-router";

// Replace with native tabs when the app has more than one section.
export default function AppLayout() {
  return <Stack screenOptions={{ headerLargeTitle: true }} />;
}
```

```tsx
// file: src/app/(app)/index.tsx
import { Stack } from "expo-router";

import { ProjectListScreen } from "@/features/projects/components/project-list-screen";

export default function ProjectsRoute() {
  return (
    <>
      <Stack.Screen options={{ title: "Projects" }} />
      <ProjectListScreen />
    </>
  );
}
```

```tsx
// file: src/features/projects/components/project-list-screen.tsx
import { FlashList } from "@shopify/flash-list";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { StateMessage } from "@/components/ui/state-message";
import { Text } from "@/components/ui/text";
import { space, useColors } from "@/theme/tokens";

import type { Project } from "../project.schemas";
import { useGetInfiniteProjects } from "../project.service";

export function ProjectListScreen() {
  const colors = useColors();
  const { data, error, isPending, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useGetInfiniteProjects();
  // Separate from isRefetching, so the spinner shows only after a pull and not on background updates.
  const [isPulling, setIsPulling] = useState(false);

  if (isPending) return <ActivityIndicator accessibilityLabel="Loading projects" style={styles.loading} />;
  if (error && !data) {
    return (
      <StateMessage
        title="Projects didn't load"
        description={error.message}
        action={{ title: "Try again", onPress: () => void refetch() }}
      />
    );
  }

  return (
    <FlashList
      data={data.pages.flatMap((page) => page.data)}
      keyExtractor={(project) => project.id}
      renderItem={({ item }) => <ProjectRow project={item} />}
      ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: colors.border }]} />}
      ListEmptyComponent={
        <StateMessage title="No projects yet" description="Projects you create on the web or here show up in this list." />
      }
      ListFooterComponent={isFetchingNextPage ? <ActivityIndicator style={styles.footer} /> : null}
      contentInsetAdjustmentBehavior="automatic"
      onEndReached={() => {
        if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
      }}
      refreshing={isPulling}
      onRefresh={() => {
        setIsPulling(true);
        void refetch().finally(() => setIsPulling(false));
      }}
    />
  );
}

function ProjectRow({ project }: { project: Project }) {
  return (
    <View style={styles.row}>
      <Text numberOfLines={1} style={styles.name}>
        {project.name}
      </Text>
      <Text variant="caption" color="textMuted">
        {project.status}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1 },
  footer: { padding: space.md },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space.md },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, paddingHorizontal: space.md },
  name: { flex: 1 },
});
```

## 7. Rules that matter on phones

- **Networks fail.** Every screen shows cached data while offline, and says so when an action needs a connection.
- **Retries.** Give payments and orders an `Idempotency-Key`; a phone often loses the answer to a request that succeeded.
- **Old versions stay installed for months.** Never remove an API field that a released app reads. Have the API report a minimum supported version and show an update screen below it.
- **Permissions.** Ask at the moment of use and explain why first. The app still works after a "no".
- **Links and notifications** open the exact screen, including from a cold start.
- **Lists** use `FlashList`. Never render long lists in a `ScrollView`.
- **Secrets.** Everything in the app bundle can be read, including `EXPO_PUBLIC_` variables. Keys that cost money stay on the server.
- **Crash reporting** is set up before the first release.

## 8. Release

| Profile | Use |
| --- | --- |
| `development` | Daily work with a development build. Expo Go cannot load custom native modules. |
| `preview` | Internal testing on real devices |
| `production` | App Store and Play Store |

- Build with `eas build`, submit with `eas submit`.
- `eas update` ships JavaScript changes without a store review. It must not contain native changes; set `runtimeVersion` to the `fingerprint` policy so an incompatible update is never installed.
- Roll out in steps, watch crash-free sessions, then go to 100%.

## 9. Before you finish

- [ ] `npx expo lint`, `npx tsc --noEmit` and `npx expo-doctor` pass
- [ ] Tried on a real iPhone and a real, slow Android phone
- [ ] Tried in flight mode, on a slow network, and after killing the app
- [ ] Largest system font, dark mode, and VoiceOver or TalkBack
- [ ] The keyboard never covers the focused input
- [ ] Loading, error, empty and content states seen
- [ ] No colour literals, and no tokens in logs or AsyncStorage
