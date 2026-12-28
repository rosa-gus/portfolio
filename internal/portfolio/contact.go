package portfolio

type ContactDetails struct {
	Heading      string             `json:"heading"`
	Introduction string             `json:"introduction"`
	Email        string             `json:"email"`
	GitHubURL    string             `json:"githubURL"`
	LinkedInURL  string             `json:"linkedInURL"`
	SourceURL    string             `json:"sourceURL"`
	Card         ContactCardContent `json:"card"`
}

type ContactCardContent struct {
	FileStem     string   `json:"fileStem"`
	PortfolioURL string   `json:"portfolioURL"`
	Occupation   string   `json:"occupation"`
	Statement    string   `json:"statement"`
	Description  string   `json:"description"`
	Tags         []string `json:"tags"`
}
