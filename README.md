# 🛡️ VulnScan - Interactive Vulnerability Scanner

A powerful CLI tool for scanning repositories for security vulnerabilities and Docker updates with interactive prompts and automatic pull request creation.

## ✨ Key Features

- **🔍 Interactive Scanning**: Scan any directory for vulnerabilities and Docker updates
- **🐳 Docker Updates**: Automatically update Docker images to stable versions (not "latest")
- **📦 Package Fixes**: Fix npm vulnerabilities with force option for breaking changes
- **🔄 Pull Request Creation**: Automatic PR creation with direct links
- **🎯 Global CLI**: Install globally and use from any directory
- **⚡ Quick Commands**: Fast scanning with minimal setup

## 🚀 Global Installation

### Install via npm (Recommended)

```bash
npm install -g vulnscan
```

### Install from Source

```bash
git clone <repository-url>
cd vulnscan
npm install
npm run build
npm link
```

## 🎯 Quick Start

### Scan Current Directory

```bash
# Navigate to any project directory
cd /path/to/your/project

# Quick scan (no prompts)
vulnscan quick

# Interactive scan with prompts for updates and PR creation
vulnscan scan --interactive
```

### Scan Specific Dockerfile

```bash
vulnscan dockerfile ./Dockerfile
```

### Initialize Configuration

```bash
vulnscan init
```

## 📋 Commands

### `vulnscan scan`

Scan current directory for vulnerabilities and Docker updates

```bash
vulnscan scan [options]

Options:
  -i, --interactive    Interactive mode with prompts for updates and PR creation
  -a, --auto-update    Automatically update Docker images and fix vulnerabilities
  -b, --backup         Create backups before updating
  -v, --verbose        Verbose output
  --docker-only        Only scan for Docker updates
  --npm-only          Only scan for npm vulnerabilities
```

### `vulnscan quick`

Quick scan of current directory (no interactive prompts)

```bash
vulnscan quick [options]

Options:
  -v, --verbose        Verbose output
```

### `vulnscan dockerfile <path>`

Scan specific Dockerfile for updates

```bash
vulnscan dockerfile ./Dockerfile [options]

Options:
  -v, --verbose        Verbose output
```

### `vulnscan init`

Create default configuration file in current directory

```bash
vulnscan init
```

## 🔧 Configuration

Create a `vulnscan.config.yaml` file in your project directory:

```yaml
whitesource:
  apiKey: "your-api-key-here"
  userKey: "your-user-key-here"
  baseUrl: "https://saas.whitesourcesoftware.com/api"

docker:
  autoUpdate: false
  backup: true

npm:
  autoFix: false
  force: false

git:
  autoCreatePR: false
```

## 🎯 Interactive Workflow

When using `--interactive` mode, the tool will:

1. **🔍 Scan** your current directory for:
   - Docker images that need updates
   - npm package vulnerabilities

2. **💬 Prompt** you with choices:
   - Update Docker images? (y/n)
   - Update npm packages? (y/n)
   - Create backup? (y/n)
   - Use --force for breaking changes? (y/n)
   - Create pull request? (y/n)

3. **🔀 Create PR** automatically:
   - Creates branch with your chosen name
   - Commits all changes
   - Pushes to remote
   - Creates pull request with direct link

## 📊 Example Output

```
🔍 Scanning directory: /path/to/project

🚀 Starting vulnerability scan...

📊 Scan Results:
🐳 Docker images found: 2
🔒 Vulnerabilities found: 4

🐳 Docker Images:
  ⚠️  UPDATE node: 18 → 20
  ✅ OK nginx: 1.25 → 1.25

🔒 Vulnerabilities:
  🔴 HIGH: 2
  🟡 MODERATE: 1
  🟢 LOW: 1

🎉 Pull request created successfully!
📎 PR URL: https://github.com/user/repo/pull/123
✨ You can view and merge the PR at the link above!
```

## 🌟 Use Cases

### Development Teams

```bash
# Scan before committing changes
vulnscan quick

# Full interactive update before release
vulnscan scan --interactive
```

### DevOps & CI/CD

```bash
# Automated scanning in pipelines
vulnscan scan --auto-update --backup

# Docker image maintenance
vulnscan dockerfile ./Dockerfile
```

### Security Teams

```bash
# Quick security assessment
vulnscan quick --verbose

# Comprehensive security update
vulnscan scan --interactive --backup
```

## 🔐 GitHub Integration

For automatic PR creation, set up GitHub CLI:

```bash
# Authenticate with GitHub
gh auth login

# Now vulnscan can create PRs automatically
vulnscan scan --interactive
```

Or use GitHub token:

```bash
export GITHUB_TOKEN=your_token_here
vulnscan scan --interactive
```

## 📦 Package Manager Support

- **npm**: Full vulnerability scanning and automatic fixes
- **yarn**: Vulnerability detection (manual fixes)
- **pnpm**: Vulnerability detection (manual fixes)

## 🐳 Docker Support

- **Stable Updates**: Updates to stable versions (18 → 20, not "latest")
- **Multi-stage Builds**: Scans all Dockerfiles in project
- **Backup Creation**: Automatic backup before updates
- **Registry Support**: Docker Hub and private registries

## 🛠️ Development

### Local Development

```bash
git clone <repository-url>
cd vulnscan
npm install
npm run build
npm run dev:cli -- scan --interactive
```

### Build for Production

```bash
npm run build
npm run prepublishOnly  # Builds and prepares for publishing
```

### Scripts

- `npm run build`: Compile TypeScript
- `npm run dev`: Run in development mode
- `npm run dev:cli`: Test CLI in development
- `npm run clean`: Clean build files
- `npm test`: Run tests

## 📋 Requirements

- **Node.js**: 16.0.0 or higher
- **Git**: For PR creation functionality
- **Docker**: Optional, for Docker image updates
- **GitHub CLI**: Optional, for automatic PR creation

## 🔒 Security Features

- **Backup Creation**: Automatic backups before any updates
- **Interactive Prompts**: Full control over what gets updated
- **Stable Versions**: Only updates to stable, tested versions
- **Audit Trail**: Detailed logging of all actions
- **Rollback Support**: Easy rollback with backups

## 🐛 Troubleshooting

### Common Issues

**"Not a git repository"**

```bash
# Initialize git repo for PR creation
git init
git add .
git commit -m "Initial commit"
```

**"GitHub CLI not available"**

```bash
# Install GitHub CLI
# macOS: brew install gh
# Ubuntu: sudo apt install gh
# Windows: scoop install gh
```

**"Permission denied"**

```bash
# Check file permissions
ls -la vulnscan.config.yaml

# Fix permissions if needed
chmod 644 vulnscan.config.yaml
```

### Debug Mode

```bash
# Enable verbose logging
vulnscan scan --verbose --interactive
```

## 📄 License

MIT License - see LICENSE file for details.

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## 📞 Support

- 🐛 **Bug Reports**: Open an issue on GitHub
- 💡 **Feature Requests**: Open an issue with "enhancement" label
- 📧 **Security Issues**: Private message for security vulnerabilities

---

**🛡️ VulnScan - Making security scanning interactive and automated!**
