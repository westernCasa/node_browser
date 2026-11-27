cask "node-research" do
  arch arm: "arm64", intel: "x64"

  version "0.13.0"
  sha256 arm:   "c713134349797560917c3aa42f17a39d499cc41cb4c086be8d148d9e7e5b1314",
         intel: "0fb9aaaa2c1ca905eeffad21350964dbed8ab8bac193cb60344b327a488b8810"

  url "https://github.com/westernCasa/node_browser/releases/download/v#{version}/NODE-#{version}-mac-#{arch}.dmg",
      verified: "github.com/westernCasa/node_browser/"
  name "NODE Research Browser"
  desc "Research browser that maps what you read and shares it with others"
  homepage "https://noderesearch.app/"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on macos: ">= :monterey"

  app "NODE.app"

  zap trash: [
    "~/Library/Application Support/NODE",
    "~/Library/Caches/app.scout.browser",
    "~/Library/Caches/app.scout.browser.ShipIt",
    "~/Library/Logs/NODE",
    "~/Library/Preferences/app.scout.browser.plist",
    "~/Library/Saved Application State/app.scout.browser.savedState",
  ]
end
