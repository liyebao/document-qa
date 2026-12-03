/** 路由表：资料库、资料集、对话、设置与回收站。 */

import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "./Layout";
import { CollectionsPage } from "../pages/CollectionsPage";
import { CollectionPage } from "../pages/CollectionPage";
import { ConversationPage } from "../pages/ConversationPage";
import { ModelSettingsPage } from "../pages/ModelSettingsPage";
import { SystemSettingsPage } from "../pages/SystemSettingsPage";
import { TrashPage } from "../pages/TrashPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<CollectionsPage />} />
          <Route path="/collections/:collectionId" element={<CollectionPage />} />
          <Route path="/conversations/:conversationId" element={<ConversationPage />} />
          <Route path="/settings" element={<Navigate to="/settings/system" replace />} />
          <Route path="/settings/system" element={<SystemSettingsPage />} />
          <Route path="/settings/models" element={<ModelSettingsPage />} />
          <Route path="/trash" element={<TrashPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
