{
  description = "where.is.zealsprince.com";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs = { nixpkgs, ... }:
    let
      systems = [ "aarch64-darwin" "x86_64-darwin" "aarch64-linux" "x86_64-linux" ];
      each = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = each (pkgs: {
        # flyctl deploys to Fly. litestream replicates the SQLite volume's backups, and sqlite3 lets me open the database by hand
        default = pkgs.mkShell {
          packages = [
            pkgs.nodejs_24
            pkgs.flyctl
            pkgs.litestream
            pkgs.sqlite
          ];
        };
      });
    };
}
