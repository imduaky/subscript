import React, { useState, useEffect } from "react";
import {
  Box,
  Button,
  Collapse,
  DialogActions,
  DialogContent,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import MenuIcon from "@mui/icons-material/Menu";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HubIcon from "@mui/icons-material/Hub";
import FolderCopyIcon from "@mui/icons-material/FolderCopy";
import TuneIcon from "@mui/icons-material/Tune";
import CodeIcon from "@mui/icons-material/Code";
import HttpIcon from "@mui/icons-material/Http";
import FilterListIcon from "@mui/icons-material/FilterList";
import MemoryIcon from "@mui/icons-material/Memory";
import RssFeedIcon from "@mui/icons-material/RssFeed";
import AccountTreeIcon from "@mui/icons-material/AccountTree";
import LinkIcon from "@mui/icons-material/Link";
import KeyIcon from "@mui/icons-material/Key";
import PeopleIcon from "@mui/icons-material/People";
import GroupsIcon from "@mui/icons-material/Groups";
import SettingsIcon from "@mui/icons-material/Settings";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import RefreshIcon from "@mui/icons-material/Refresh";
import DarkModeIcon from "@mui/icons-material/DarkMode";
import LightModeIcon from "@mui/icons-material/LightMode";
import SettingsBrightnessIcon from "@mui/icons-material/SettingsBrightness";
import TranslateIcon from "@mui/icons-material/Translate";
import DnsIcon from "@mui/icons-material/Dns";
import LogoutIcon from "@mui/icons-material/Logout";
import LockResetIcon from "@mui/icons-material/LockReset";
import CheckIcon from "@mui/icons-material/Check";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useApp } from "../context/AppContext.jsx";
import { setAppLanguage } from "../i18n/index.js";
import { MD3_COLOR_THEMES } from "../theme/theme.js";
import PlainHint from "./PlainHint.jsx";
import AppDialog from "./AppDialog.jsx";
import DialogHeader from "./DialogHeader.jsx";

const SIDEBAR_COLLAPSED_KEY = "subscript_sidebar_collapsed";

/**
 * Four-region edge-to-edge layout with collapsible desktop sidebar and expandable sub-menus
 * (including Script Library split into Request / NodeGroup / Node sub-items).
 */
export default function AppShell({ children }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const location = useLocation();
  const navigate = useNavigate();

  const {
    mode,
    backends,
    activeBackend,
    user,
    isOwner,
    themePref,
    resolvedThemeMode,
    colorTheme,
    setThemeMode,
    setColorTheme,
    selectBackendById,
    switchToLocalMode,
    logout,
    toolbarContent,
    request,
    notify,
  } = useApp();

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [scriptsSubOpen, setScriptsSubOpen] = useState(() =>
    location.pathname.startsWith("/scripts"),
  );
  const [scriptsMenuAnchor, setScriptsMenuAnchor] = useState(null);
  const [backendMenuAnchor, setBackendMenuAnchor] = useState(null);
  const [themeMenuAnchor, setThemeMenuAnchor] = useState(null);

  // Self-service password reset dialog
  const [pwOpen, setPwOpen] = useState(false);
  const [refreshingCache, setRefreshingCache] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwError, setPwError] = useState("");

  useEffect(() => {
    if (location.pathname.startsWith("/scripts")) {
      setScriptsSubOpen(true);
    }
  }, [location.pathname]);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleChangeOwnPassword = async (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setPwError(t("auth.passwordMismatch"));
      return;
    }
    setPwError("");
    try {
      await request("/api/auth/me", {
        method: "PATCH",
        body: { currentPassword, newPassword },
      });
      setPwOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      notify(t("auth.passwordUpdated"), "success");
    } catch (err) {
      setPwError(err.message);
    }
  };

  const isBackend = mode === "backend";
  const effectiveCollapsed = !isMobile && sidebarCollapsed;

  const themeTooltip =
    themePref === "system"
      ? t("settings.themeSystem")
      : themePref === "dark"
        ? t("settings.themeDark")
        : t("settings.themeLight");

  const handleRefreshCacheAndReload = async () => {
    if (refreshingCache) return;
    setRefreshingCache(true);
    try {
      const res = await request("/api/cache/refresh", {
        method: "POST",
        body: {},
      });
      try {
        sessionStorage.setItem(
          "subscript_post_reload_toast",
          JSON.stringify({
            message: t("common.cacheRefreshed", { count: res.cleared }),
            severity: "success",
          }),
        );
      } catch {
        // ignore storage errors
      }
      window.location.reload();
    } catch (err) {
      setRefreshingCache(false);
      notify(err.message, "error");
    }
  };

  const openChangePasswordDialog = () => {
    setPwError("");
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPwOpen(true);
  };

  const scriptSubItems = [
    {
      path: "/scripts/request",
      label: t("scripts.typeRequest"),
      icon: <HttpIcon fontSize="small" />,
    },
    {
      path: "/scripts/node-group",
      label: t("scripts.typeNodeGroup"),
      icon: <FilterListIcon fontSize="small" />,
    },
    {
      path: "/scripts/node",
      label: t("scripts.typeNode"),
      icon: <MemoryIcon fontSize="small" />,
    },
    {
      path: "/scripts/subscribe",
      label: t("scripts.typeSubscribe"),
      icon: <RssFeedIcon fontSize="small" />,
    },
  ];

  const navGroups = [
    {
      title: t("navGroups.nodes"),
      items: [
        {
          path: "/nodes",
          label: t("nav.nodes"),
          icon: <HubIcon fontSize="small" />,
        },
        {
          path: "/groups",
          label: t("nav.groups"),
          icon: <FolderCopyIcon fontSize="small" />,
        },
        ...(isBackend
          ? [
              {
                path: "/sources",
                label: t("nav.sources"),
                icon: <RssFeedIcon fontSize="small" />,
              },
            ]
          : []),
        {
          path: "/overrides",
          label: t("nav.overrides"),
          icon: <TuneIcon fontSize="small" />,
        },
      ],
    },
    ...(isBackend
      ? [
          {
            title: t("navGroups.subscriptions"),
            items: [
              {
                key: "scripts-group",
                pathPrefix: "/scripts",
                label: t("nav.scripts"),
                icon: <CodeIcon fontSize="small" />,
                children: scriptSubItems,
              },
              {
                path: "/pipelines",
                label: t("nav.pipelines"),
                icon: <AccountTreeIcon fontSize="small" />,
              },
              {
                path: "/subscriptions",
                label: t("nav.subscriptions"),
                icon: <LinkIcon fontSize="small" />,
              },
              {
                path: "/secrets",
                label: t("nav.secrets"),
                icon: <KeyIcon fontSize="small" />,
              },
            ],
          },
        ]
      : []),
    ...(isBackend
      ? [
          {
            title: t("navGroups.users"),
            items: [
              ...(isOwner
                ? [
                    {
                      path: "/user-groups",
                      label: t("nav.userGroups"),
                      icon: <GroupsIcon fontSize="small" />,
                    },
                    {
                      path: "/users",
                      label: t("nav.users"),
                      icon: <PeopleIcon fontSize="small" />,
                    },
                  ]
                : []),
              {
                path: "/me",
                label: t("nav.me"),
                icon: <AccountCircleIcon fontSize="small" />,
              },
            ],
          },
        ]
      : []),
    {
      title: t("navGroups.system"),
      items: [
        {
          path: "/settings",
          label: t("nav.settings"),
          icon: <SettingsIcon fontSize="small" />,
        },
      ],
    },
  ];

  const themeIcon =
    themePref === "dark" ? (
      <DarkModeIcon fontSize="small" />
    ) : themePref === "light" ? (
      <LightModeIcon fontSize="small" />
    ) : (
      <SettingsBrightnessIcon fontSize="small" />
    );

  const toggleLanguage = () => {
    setAppLanguage(i18n.language === "zh-CN" ? "en-US" : "zh-CN");
  };

  const renderSidebarBody = (collapsed) => (
    <>
      <Box className="subscript-sidebar-nav">
        {navGroups.map((group, gIdx) => (
          <Box key={group.title} sx={{ mb: collapsed ? 1 : 1.5 }}>
            {collapsed ? (
              gIdx > 0 && <Divider sx={{ my: 0.75 }} />
            ) : (
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{
                  px: 1.25,
                  py: 0.5,
                  display: "block",
                  fontWeight: 600,
                  letterSpacing: 0.5,
                  textTransform: "uppercase",
                  fontSize: "0.68rem",
                }}
              >
                {group.title}
              </Typography>
            )}
            <List dense disablePadding>
              {group.items.map((item) => {
                if (item.children) {
                  const groupActive = location.pathname.startsWith(
                    item.pathPrefix,
                  );
                  const buttonEl = (
                    <ListItemButton
                      selected={collapsed && groupActive}
                      onClick={(e) => {
                        if (collapsed) {
                          setScriptsMenuAnchor(e.currentTarget);
                        } else {
                          setScriptsSubOpen((v) => !v);
                        }
                      }}
                      sx={{
                        borderRadius: "9999px",
                        mb: 0.4,
                        py: collapsed ? 0 : 0.7,
                        minHeight: collapsed ? 36 : 38,
                        width: collapsed ? 44 : "100%",
                        mx: collapsed ? "auto" : 0,
                        justifyContent: collapsed ? "center" : "flex-start",
                        px: collapsed ? 0 : 1.75,
                      }}
                    >
                      <ListItemIcon
                        sx={{
                          minWidth: collapsed ? 0 : 32,
                          justifyContent: "center",
                          color: groupActive ? "primary.main" : "inherit",
                        }}
                      >
                        {item.icon}
                      </ListItemIcon>
                      {!collapsed && (
                        <>
                          <ListItemText
                            primary={item.label}
                            primaryTypographyProps={{
                              fontSize: 13.5,
                              fontWeight: groupActive ? 600 : 400,
                            }}
                          />
                          {scriptsSubOpen ? (
                            <ExpandLessIcon
                              fontSize="small"
                              sx={{ opacity: 0.7 }}
                            />
                          ) : (
                            <ExpandMoreIcon
                              fontSize="small"
                              sx={{ opacity: 0.7 }}
                            />
                          )}
                        </>
                      )}
                    </ListItemButton>
                  );

                  return (
                    <Box key={item.key}>
                      {collapsed ? (
                        <Tooltip title={item.label} placement="right" arrow>
                          {buttonEl}
                        </Tooltip>
                      ) : (
                        buttonEl
                      )}
                      {!collapsed && (
                        <Collapse
                          in={scriptsSubOpen}
                          timeout="auto"
                          unmountOnExit
                        >
                          <List dense disablePadding sx={{ pl: 2 }}>
                            {item.children.map((sub) => {
                              const subActive = location.pathname === sub.path;
                              return (
                                <ListItemButton
                                  key={sub.path}
                                  selected={subActive}
                                  onClick={() => {
                                    navigate(sub.path);
                                    setMobileDrawerOpen(false);
                                  }}
                                  sx={{
                                    borderRadius: "9999px",
                                    mb: 0.3,
                                    py: 0.55,
                                    px: 1.5,
                                  }}
                                >
                                  <ListItemIcon
                                    sx={{
                                      minWidth: 28,
                                      color: subActive
                                        ? "primary.main"
                                        : "text.secondary",
                                    }}
                                  >
                                    {sub.icon}
                                  </ListItemIcon>
                                  <ListItemText
                                    primary={sub.label}
                                    primaryTypographyProps={{
                                      fontSize: 12.75,
                                      fontWeight: subActive ? 600 : 400,
                                    }}
                                  />
                                </ListItemButton>
                              );
                            })}
                          </List>
                        </Collapse>
                      )}
                    </Box>
                  );
                }

                const active = location.pathname === item.path;
                const btn = (
                  <ListItemButton
                    key={item.path}
                    selected={active}
                    onClick={() => {
                      navigate(item.path);
                      setMobileDrawerOpen(false);
                    }}
                    sx={{
                      borderRadius: "9999px",
                      mb: 0.4,
                      py: collapsed ? 0 : 0.7,
                      minHeight: collapsed ? 36 : 38,
                      width: collapsed ? 44 : "100%",
                      mx: collapsed ? "auto" : 0,
                      justifyContent: collapsed ? "center" : "flex-start",
                      px: collapsed ? 0 : 1.75,
                    }}
                  >
                    <ListItemIcon
                      sx={{
                        minWidth: collapsed ? 0 : 32,
                        justifyContent: "center",
                        color: active ? "primary.main" : "inherit",
                      }}
                    >
                      {item.icon}
                    </ListItemIcon>
                    {!collapsed && (
                      <ListItemText
                        primary={item.label}
                        primaryTypographyProps={{
                          fontSize: 13.5,
                          fontWeight: active ? 600 : 400,
                        }}
                      />
                    )}
                  </ListItemButton>
                );

                return collapsed ? (
                  <Tooltip
                    key={item.path}
                    title={item.label}
                    placement="right"
                    arrow
                  >
                    {btn}
                  </Tooltip>
                ) : (
                  btn
                );
              })}
            </List>
          </Box>
        ))}
      </Box>

      {/* Bottom-left Floating Quick Settings Bubble */}
      <Box className="subscript-sidebar-quickbar">
        {collapsed ? (
          <Stack spacing={0.5} alignItems="center">
            <Tooltip
              title={
                isBackend
                  ? activeBackend?.name || t("app.modeBackend")
                  : t("app.modeLocal")
              }
              placement="right"
            >
              <IconButton
                size="small"
                onClick={(e) => setBackendMenuAnchor(e.currentTarget)}
              >
                <DnsIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={t("settings.language")} placement="right">
              <IconButton size="small" onClick={toggleLanguage}>
                <TranslateIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={themeTooltip} placement="right">
              <IconButton
                size="small"
                onClick={(e) => setThemeMenuAnchor(e.currentTarget)}
              >
                {themeIcon}
              </IconButton>
            </Tooltip>
            {isBackend && isOwner && (
              <Tooltip title={t("common.refreshCache")} placement="right">
                <span>
                  <IconButton
                    size="small"
                    disabled={refreshingCache}
                    onClick={handleRefreshCacheAndReload}
                  >
                    <RefreshIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            )}
            {isBackend && user && (
              <>
                <Tooltip title={t("auth.changePassword")} placement="right">
                  <IconButton size="small" onClick={openChangePasswordDialog}>
                    <LockResetIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip
                  title={`${t("app.logout")} (${user.username})`}
                  placement="right"
                >
                  <IconButton size="small" onClick={logout}>
                    <LogoutIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </>
            )}
          </Stack>
        ) : (
          <Stack spacing={1}>
            <Button
              size="small"
              variant="outlined"
              fullWidth
              startIcon={<DnsIcon fontSize="small" />}
              onClick={(e) => setBackendMenuAnchor(e.currentTarget)}
              sx={{
                justifyContent: "flex-start",
                overflow: "hidden",
                borderRadius: "9999px",
                bgcolor: theme.md3.surfaceContainer,
                borderColor: "transparent",
                px: 1.5,
                py: 0.65,
                "&:hover": {
                  bgcolor: theme.md3.surfaceHigh,
                  borderColor: "divider",
                },
              }}
            >
              <Box
                component="span"
                sx={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {isBackend
                  ? activeBackend?.name || t("app.modeBackend")
                  : t("app.modeLocal")}
              </Box>
            </Button>

            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
            >
              <Stack direction="row" spacing={0.5}>
                <Tooltip title={t("settings.language")}>
                  <IconButton size="small" onClick={toggleLanguage}>
                    <TranslateIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip title={themeTooltip}>
                  <IconButton
                    size="small"
                    onClick={(e) => setThemeMenuAnchor(e.currentTarget)}
                  >
                    {themeIcon}
                  </IconButton>
                </Tooltip>
                {isBackend && isOwner && (
                  <Tooltip title={t("common.refreshCache")}>
                    <span>
                      <IconButton
                        size="small"
                        disabled={refreshingCache}
                        onClick={handleRefreshCacheAndReload}
                      >
                        <RefreshIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                )}
              </Stack>

              {isBackend && user && (
                <Stack
                  direction="row"
                  spacing={0.25}
                  alignItems="center"
                  sx={{ minWidth: 0 }}
                >
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    noWrap
                    sx={{ maxWidth: 68 }}
                  >
                    {user.username}
                  </Typography>
                  <Tooltip title={t("auth.changePassword")}>
                    <IconButton size="small" onClick={openChangePasswordDialog}>
                      <LockResetIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={t("app.logout")}>
                    <IconButton size="small" onClick={logout}>
                      <LogoutIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
              )}
            </Stack>
          </Stack>
        )}
      </Box>
    </>
  );

  return (
    <Box
      className={`subscript-grid-shell${effectiveCollapsed ? " is-collapsed" : ""}`}
      sx={{
        bgcolor: theme.md3.surfaceContainer,
        "--sub-divider": theme.palette.divider,
      }}
    >
      {/* Region 1: Top-Left Header with Collapse Toggle */}
      <Box className="subscript-shell-header">
        {!effectiveCollapsed && (
          <Stack
            direction="row"
            spacing={1}
            alignItems="baseline"
            sx={{ minWidth: 0, overflow: "hidden" }}
          >
            <Typography
              variant="h6"
              color="primary"
              noWrap
              sx={{ letterSpacing: 0.4 }}
            >
              {t("app.title")}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap>
              {isBackend
                ? isOwner
                  ? t("app.ownerRole")
                  : t("app.userRole")
                : t("app.modeLocal")}
            </Typography>
          </Stack>
        )}
        <Tooltip
          title={
            effectiveCollapsed
              ? t("nav.expandSidebar")
              : t("nav.collapseSidebar")
          }
        >
          <IconButton size="small" onClick={toggleSidebarCollapsed}>
            {effectiveCollapsed ? (
              <ChevronRightIcon fontSize="small" />
            ) : (
              <ChevronLeftIcon fontSize="small" />
            )}
          </IconButton>
        </Tooltip>
      </Box>

      {/* Region 2: Top-Right Page Toolbar */}
      <Box className="subscript-shell-toolbar">
        {isMobile && (
          <IconButton size="small" onClick={() => setMobileDrawerOpen(true)}>
            <MenuIcon fontSize="small" />
          </IconButton>
        )}
        <Box
          sx={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            gap: 1,
            minWidth: 0,
          }}
        >
          {toolbarContent}
        </Box>
      </Box>

      {/* Region 3: Left Collapsible Grouped Sidebar + Floating Quick Settings Bubble */}
      <Box className="subscript-shell-sidebar">
        {renderSidebarBody(effectiveCollapsed)}
      </Box>

      {/* Mobile Sidebar Drawer */}
      <Drawer
        open={mobileDrawerOpen}
        onClose={() => setMobileDrawerOpen(false)}
        sx={{
          display: { md: "none" },
          "& .MuiDrawer-paper": {
            width: 268,
            display: "flex",
            flexDirection: "column",
            bgcolor: theme.md3.surfaceContainer,
          },
        }}
      >
        <Box sx={{ px: 2.25, pt: 2, pb: 1 }}>
          <Typography variant="h6" color="primary">
            {t("app.title")}
          </Typography>
        </Box>
        {renderSidebarBody(false)}
      </Drawer>

      {/* Region 4: Edge-to-Edge Main Content */}
      <Box className="subscript-shell-main subscript-fade-in">{children}</Box>

      {/* Collapsed Sidebar Scripts Sub-Menu Popover */}
      <Menu
        anchorEl={scriptsMenuAnchor}
        open={Boolean(scriptsMenuAnchor)}
        onClose={() => setScriptsMenuAnchor(null)}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
      >
        {scriptSubItems.map((sub) => (
          <MenuItem
            key={sub.path}
            selected={location.pathname === sub.path}
            onClick={() => {
              setScriptsMenuAnchor(null);
              navigate(sub.path);
            }}
          >
            <ListItemIcon sx={{ minWidth: 30 }}>{sub.icon}</ListItemIcon>
            <ListItemText primary={sub.label} />
          </MenuItem>
        ))}
      </Menu>

      {/* Multi-Backend Quick Switch Menu */}
      <Menu
        anchorEl={backendMenuAnchor}
        open={Boolean(backendMenuAnchor)}
        onClose={() => setBackendMenuAnchor(null)}
      >
        {backends.map((b) => (
          <MenuItem
            key={b.id}
            selected={isBackend && activeBackend?.id === b.id}
            onClick={async () => {
              setBackendMenuAnchor(null);
              try {
                await selectBackendById(b.id);
              } catch (err) {
                notify(err.message, "error");
              }
            }}
          >
            <Box>
              <Typography variant="body2">{b.name}</Typography>
              <Typography variant="caption" color="text.secondary">
                {b.url}
              </Typography>
            </Box>
          </MenuItem>
        ))}
        <MenuItem
          selected={!isBackend}
          onClick={() => {
            setBackendMenuAnchor(null);
            switchToLocalMode();
          }}
        >
          {t("app.modeLocal")}
        </MenuItem>
        <Divider />
        <MenuItem
          onClick={() => {
            setBackendMenuAnchor(null);
            navigate("/settings");
          }}
        >
          {t("settings.backendsSection")}
        </MenuItem>
      </Menu>

      {/* Theme Quick Menu (Appearance Mode + MD3 Color Theme Swatches) */}
      <Menu
        anchorEl={themeMenuAnchor}
        open={Boolean(themeMenuAnchor)}
        onClose={() => setThemeMenuAnchor(null)}
        slotProps={{ paper: { sx: { minWidth: 216 } } }}
      >
        <MenuItem
          selected={themePref === "system"}
          onClick={() => {
            setThemeMode("system");
            setThemeMenuAnchor(null);
          }}
        >
          <ListItemIcon sx={{ minWidth: 30 }}>
            <SettingsBrightnessIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary={t("settings.themeSystem")} />
          {themePref === "system" && (
            <CheckIcon fontSize="small" color="primary" />
          )}
        </MenuItem>
        <MenuItem
          selected={themePref === "light"}
          onClick={() => {
            setThemeMode("light");
            setThemeMenuAnchor(null);
          }}
        >
          <ListItemIcon sx={{ minWidth: 30 }}>
            <LightModeIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary={t("settings.themeLight")} />
          {themePref === "light" && (
            <CheckIcon fontSize="small" color="primary" />
          )}
        </MenuItem>
        <MenuItem
          selected={themePref === "dark"}
          onClick={() => {
            setThemeMode("dark");
            setThemeMenuAnchor(null);
          }}
        >
          <ListItemIcon sx={{ minWidth: 30 }}>
            <DarkModeIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary={t("settings.themeDark")} />
          {themePref === "dark" && (
            <CheckIcon fontSize="small" color="primary" />
          )}
        </MenuItem>
        <Divider sx={{ my: 0.75 }} />
        <Box sx={{ px: 1.5, pt: 0.5, pb: 1 }}>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: "block", mb: 1, fontWeight: 600 }}
          >
            {t("settings.colorThemeLabel")}
          </Typography>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(5, 28px)",
              gap: 0.85,
              alignItems: "center",
            }}
          >
            {MD3_COLOR_THEMES.map((preset) => {
              const selected = colorTheme === preset.id;
              const swatchColor =
                resolvedThemeMode === "dark"
                  ? preset.swatch.dark
                  : preset.swatch.light;
              return (
                <Tooltip
                  key={preset.id}
                  title={t(`settings.colorTheme_${preset.id}`)}
                  arrow
                >
                  <Box
                    component="button"
                    type="button"
                    aria-label={t(`settings.colorTheme_${preset.id}`)}
                    onClick={() => setColorTheme(preset.id)}
                    sx={{
                      width: 28,
                      height: 28,
                      borderRadius: "9999px",
                      border: selected
                        ? "2px solid"
                        : "1.5px solid transparent",
                      borderColor: selected ? "text.primary" : "transparent",
                      p: "2px",
                      bgcolor: "transparent",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      transition:
                        "transform 140ms ease, border-color 140ms ease",
                      "&:hover": { transform: "scale(1.1)" },
                    }}
                  >
                    <Box
                      sx={{
                        width: "100%",
                        height: "100%",
                        borderRadius: "9999px",
                        bgcolor: swatchColor,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {selected && (
                        <CheckIcon
                          sx={{
                            fontSize: 13,
                            color:
                              resolvedThemeMode === "dark"
                                ? "#111418"
                                : "#ffffff",
                          }}
                        />
                      )}
                    </Box>
                  </Box>
                </Tooltip>
              );
            })}
          </Box>
        </Box>
      </Menu>

      {/* Self-service Change Password Dialog */}
      <AppDialog
        open={pwOpen}
        onClose={() => setPwOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <form onSubmit={handleChangeOwnPassword}>
          <DialogHeader
            title={t("auth.changePassword")}
            onClose={() => setPwOpen(false)}
          />
          <DialogContent dividers>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              {pwError && <PlainHint severity="error">{pwError}</PlainHint>}
              <TextField
                label={t("auth.currentPassword")}
                type="password"
                size="small"
                fullWidth
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <TextField
                label={t("auth.newPassword")}
                type="password"
                size="small"
                fullWidth
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <TextField
                label={t("auth.confirmPassword")}
                type="password"
                size="small"
                fullWidth
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button
              type="submit"
              variant="contained"
              disabled={
                !currentPassword || newPassword.length < 6 || !confirmPassword
              }
            >
              {t("common.save")}
            </Button>
          </DialogActions>
        </form>
      </AppDialog>
    </Box>
  );
}
